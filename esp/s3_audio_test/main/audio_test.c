#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/event_groups.h"
#include "freertos/semphr.h"

#include "esp_log.h"
#include "esp_err.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "esp_http_server.h"
#include "nvs_flash.h"

#include "driver/i2s_std.h"
#include "driver/gpio.h"

static const char *TAG = "s3_record";

/* ===================== WiFi 配置 ===================== */

#define WIFI_SSID      "qupu"
#define WIFI_PASS      "1231yz233"

#define WIFI_CONNECTED_BIT BIT0
static EventGroupHandle_t wifi_event_group;

/* ===================== INMP441 引脚配置 ===================== */

/*
 * INMP441 接线：
 *
 * VDD -> 3.3V
 * GND -> GND
 * SCK -> GPIO4
 * WS  -> GPIO5
 * SD  -> GPIO6
 * L/R -> GND
 */

#define MIC_I2S_BCLK_GPIO   GPIO_NUM_4
#define MIC_I2S_WS_GPIO     GPIO_NUM_5
#define MIC_I2S_DIN_GPIO    GPIO_NUM_6

/* ===================== 录音参数 ===================== */

#define SAMPLE_RATE         16000
#define RECORD_SECONDS      5
#define RECORD_SAMPLES      (SAMPLE_RATE * RECORD_SECONDS)
#define READ_SAMPLES        512

/*
 * INMP441 输出是 32bit 中承载 24bit 数据。
 * 如果录音声音太小，可以把 MIC_SHIFT 从 14 改成 12。
 * 如果声音爆音，可以改成 15 或 16。
 */
#define MIC_SHIFT           14

static i2s_chan_handle_t rx_chan = NULL;
static SemaphoreHandle_t record_mutex = NULL;

/*
 * 注意：这两个数组必须是全局静态，不能放在 app_main 或 handler 里面。
 * 否则容易 main task stack overflow。
 */
static int32_t i2s_read_buf[READ_SAMPLES];
static int16_t pcm_record_buf[RECORD_SAMPLES];

/* ===================== WAV 头生成 ===================== */

static void write_u16_le(uint8_t *buf, int offset, uint16_t value)
{
    buf[offset] = value & 0xff;
    buf[offset + 1] = (value >> 8) & 0xff;
}

static void write_u32_le(uint8_t *buf, int offset, uint32_t value)
{
    buf[offset] = value & 0xff;
    buf[offset + 1] = (value >> 8) & 0xff;
    buf[offset + 2] = (value >> 16) & 0xff;
    buf[offset + 3] = (value >> 24) & 0xff;
}

static void make_wav_header(uint8_t *header, uint32_t pcm_data_size)
{
    uint32_t sample_rate = SAMPLE_RATE;
    uint16_t bits_per_sample = 16;
    uint16_t channels = 1;
    uint32_t byte_rate = sample_rate * channels * bits_per_sample / 8;
    uint16_t block_align = channels * bits_per_sample / 8;
    uint32_t riff_size = 36 + pcm_data_size;

    memcpy(header + 0, "RIFF", 4);
    write_u32_le(header, 4, riff_size);
    memcpy(header + 8, "WAVE", 4);

    memcpy(header + 12, "fmt ", 4);
    write_u32_le(header, 16, 16);
    write_u16_le(header, 20, 1);
    write_u16_le(header, 22, channels);
    write_u32_le(header, 24, sample_rate);
    write_u32_le(header, 28, byte_rate);
    write_u16_le(header, 32, block_align);
    write_u16_le(header, 34, bits_per_sample);

    memcpy(header + 36, "data", 4);
    write_u32_le(header, 40, pcm_data_size);
}

/* ===================== I2S 麦克风初始化 ===================== */

static void i2s_mic_init(void)
{
    i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(
        I2S_NUM_1,
        I2S_ROLE_MASTER
    );

    ESP_ERROR_CHECK(i2s_new_channel(&chan_cfg, NULL, &rx_chan));

    i2s_std_config_t std_cfg = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(SAMPLE_RATE),

        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(
            I2S_DATA_BIT_WIDTH_32BIT,
            I2S_SLOT_MODE_MONO
        ),

        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,
            .bclk = MIC_I2S_BCLK_GPIO,
            .ws = MIC_I2S_WS_GPIO,
            .dout = I2S_GPIO_UNUSED,
            .din = MIC_I2S_DIN_GPIO,

            .invert_flags = {
                .mclk_inv = false,
                .bclk_inv = false,
                .ws_inv = false,
            },
        },
    };

    /*
     * L/R 接 GND 时一般是 LEFT。
     * 如果录出来全是静音，可以改成 I2S_STD_SLOT_RIGHT。
     */
    std_cfg.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;

    ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx_chan, &std_cfg));
    ESP_ERROR_CHECK(i2s_channel_enable(rx_chan));

    ESP_LOGI(TAG, "INMP441 I2S mic init success");
}

/* ===================== 录音函数 ===================== */

static int16_t convert_i2s_sample_to_pcm16(int32_t raw)
{
    int32_t s = raw >> MIC_SHIFT;

    if (s > 32767)
    {
        s = 32767;
    }
    else if (s < -32768)
    {
        s = -32768;
    }

    return (int16_t)s;
}

static esp_err_t record_audio_3s(void)
{
    ESP_LOGI(TAG, "Start recording %d seconds...", RECORD_SECONDS);

    int recorded = 0;
    size_t bytes_read = 0;

    memset(pcm_record_buf, 0, sizeof(pcm_record_buf));

    while (recorded < RECORD_SAMPLES)
    {
        memset(i2s_read_buf, 0, sizeof(i2s_read_buf));

        esp_err_t ret = i2s_channel_read(
            rx_chan,
            i2s_read_buf,
            sizeof(i2s_read_buf),
            &bytes_read,
            pdMS_TO_TICKS(1000)
        );

        if (ret != ESP_OK)
        {
            ESP_LOGE(TAG, "i2s read failed: %s", esp_err_to_name(ret));
            return ret;
        }

        int sample_count = bytes_read / sizeof(int32_t);

        for (int i = 0; i < sample_count && recorded < RECORD_SAMPLES; i++)
        {
            pcm_record_buf[recorded] = convert_i2s_sample_to_pcm16(i2s_read_buf[i]);
            recorded++;
        }
    }

    ESP_LOGI(TAG, "Recording done, samples=%d", recorded);

    return ESP_OK;
}

/* ===================== WiFi ===================== */

static void wifi_event_handler(
    void *arg,
    esp_event_base_t event_base,
    int32_t event_id,
    void *event_data
)
{
    if (event_base == WIFI_EVENT && event_id == WIFI_EVENT_STA_START)
    {
        esp_wifi_connect();
    }
    else if (event_base == WIFI_EVENT && event_id == WIFI_EVENT_STA_DISCONNECTED)
    {
        ESP_LOGW(TAG, "WiFi disconnected, retrying...");
        esp_wifi_connect();
    }
    else if (event_base == IP_EVENT && event_id == IP_EVENT_STA_GOT_IP)
    {
        ip_event_got_ip_t *event = (ip_event_got_ip_t *)event_data;

        ESP_LOGI(TAG, "Got IP: " IPSTR, IP2STR(&event->ip_info.ip));

        xEventGroupSetBits(wifi_event_group, WIFI_CONNECTED_BIT);
    }
}

static void wifi_init_sta(void)
{
    wifi_event_group = xEventGroupCreate();

    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    esp_netif_create_default_wifi_sta();

    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();

    ESP_ERROR_CHECK(esp_wifi_init(&cfg));

    ESP_ERROR_CHECK(esp_event_handler_instance_register(
        WIFI_EVENT,
        ESP_EVENT_ANY_ID,
        &wifi_event_handler,
        NULL,
        NULL
    ));

    ESP_ERROR_CHECK(esp_event_handler_instance_register(
        IP_EVENT,
        IP_EVENT_STA_GOT_IP,
        &wifi_event_handler,
        NULL,
        NULL
    ));

    wifi_config_t wifi_config = {
        .sta = {
            .ssid = WIFI_SSID,
            .password = WIFI_PASS,
        },
    };

    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &wifi_config));
    ESP_ERROR_CHECK(esp_wifi_start());

    ESP_LOGI(TAG, "wifi_init_sta finished, connecting to %s...", WIFI_SSID);

    xEventGroupWaitBits(
        wifi_event_group,
        WIFI_CONNECTED_BIT,
        pdFALSE,
        pdTRUE,
        portMAX_DELAY
    );

    ESP_LOGI(TAG, "WiFi connected");
}

/* ===================== HTTP 接口 ===================== */

static esp_err_t index_handler(httpd_req_t *req)
{
    const char *html =
        "<!DOCTYPE html>"
        "<html>"
        "<head>"
        "<meta charset=\"UTF-8\">"
        "<title>ESP32S3 Recorder</title>"
        "</head>"
        "<body>"
        "<h2>ESP32S3 INMP441 Recorder</h2>"
        "<p><a href=\"/record\">录音 3 秒并下载 WAV</a></p>"
        "</body>"
        "</html>";

    httpd_resp_set_type(req, "text/html");
    httpd_resp_send(req, html, HTTPD_RESP_USE_STRLEN);

    return ESP_OK;
}

static esp_err_t record_handler(httpd_req_t *req)
{
    ESP_LOGI(TAG, "HTTP /record");

    if (xSemaphoreTake(record_mutex, pdMS_TO_TICKS(1000)) != pdTRUE)
    {
        httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Recorder busy");
        return ESP_FAIL;
    }

    esp_err_t ret = record_audio_3s();

    if (ret != ESP_OK)
    {
        xSemaphoreGive(record_mutex);
        httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Record failed");
        return ESP_FAIL;
    }

    uint8_t wav_header[44];
    uint32_t pcm_data_size = sizeof(pcm_record_buf);

    make_wav_header(wav_header, pcm_data_size);

    httpd_resp_set_type(req, "audio/wav");
    httpd_resp_set_hdr(req, "Content-Disposition", "attachment; filename=record.wav");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");

    /*
     * 先发送 WAV 头，再发送 PCM 数据。
     */
    ret = httpd_resp_send_chunk(req, (const char *)wav_header, sizeof(wav_header));

    if (ret == ESP_OK)
    {
        ret = httpd_resp_send_chunk(
            req,
            (const char *)pcm_record_buf,
            sizeof(pcm_record_buf)
        );
    }

    if (ret == ESP_OK)
    {
        ret = httpd_resp_send_chunk(req, NULL, 0);
    }

    xSemaphoreGive(record_mutex);

    ESP_LOGI(TAG, "WAV sent, size=%u bytes", (unsigned int)(44 + pcm_data_size));

    return ret;
}

static void start_http_server(void)
{
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.server_port = 80;
    config.stack_size = 8192;

    httpd_handle_t server = NULL;

    esp_err_t ret = httpd_start(&server, &config);

    if (ret != ESP_OK)
    {
        ESP_LOGE(TAG, "HTTP server start failed: %s", esp_err_to_name(ret));
        return;
    }

    httpd_uri_t index_uri = {
        .uri = "/",
        .method = HTTP_GET,
        .handler = index_handler,
        .user_ctx = NULL
    };

    httpd_uri_t record_uri = {
        .uri = "/record",
        .method = HTTP_GET,
        .handler = record_handler,
        .user_ctx = NULL
    };

    httpd_register_uri_handler(server, &index_uri);
    httpd_register_uri_handler(server, &record_uri);

    ESP_LOGI(TAG, "HTTP server started");
    ESP_LOGI(TAG, "Open browser: http://ESP32_AUDIO_IP/");
    ESP_LOGI(TAG, "Record URL: http://ESP32_AUDIO_IP/record");
}

/* ===================== app_main ===================== */

void app_main(void)
{
    ESP_LOGI(TAG, "ESP32S3 INMP441 WAV recorder start");

    esp_err_t ret = nvs_flash_init();

    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND)
    {
        ESP_ERROR_CHECK(nvs_flash_erase());
        ESP_ERROR_CHECK(nvs_flash_init());
    }
    else
    {
        ESP_ERROR_CHECK(ret);
    }

    record_mutex = xSemaphoreCreateMutex();

    if (record_mutex == NULL)
    {
        ESP_LOGE(TAG, "record_mutex create failed");
        return;
    }

    i2s_mic_init();

    wifi_init_sta();

    start_http_server();

    ESP_LOGI(TAG, "System ready");

    while (1)
    {
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}