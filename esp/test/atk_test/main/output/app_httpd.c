#include <stdio.h>
#include <string.h>

#include "esp_camera.h"
#include "esp_http_server.h"
#include "esp_log.h"

#include "app_httpd.h"

static const char *TAG = "camera_httpd";

/* MJPEG 边界 */
#define PART_BOUNDARY "123456789000000000000987654321"

static const char *_STREAM_CONTENT_TYPE =
    "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;

static const char *_STREAM_BOUNDARY =
    "\r\n--" PART_BOUNDARY "\r\n";

static const char *_STREAM_PART =
    "Content-Type: image/jpeg\r\n"
    "Content-Length: %u\r\n\r\n";

/* 首页 HTML */
static const char INDEX_HTML[] =
    "<!DOCTYPE html>"
    "<html>"
    "<head>"
    "<meta charset=\"UTF-8\">"
    "<title>ESP32 Camera</title>"
    "<style>"
    "body{background:#202124;color:white;text-align:center;font-family:Arial;}"
    "img{width:90%;max-width:640px;border-radius:10px;}"
    "</style>"
    "</head>"
    "<body>"
    "<h2>ESP32-S3 Camera</h2>"
    "<p>Camera Stream</p>"
    "<img src=\"/stream\">"
    "</body>"
    "</html>";

/* 主页处理函数 */
static esp_err_t index_handler(httpd_req_t *req)
{
    httpd_resp_set_type(req, "text/html");
    return httpd_resp_send(req, INDEX_HTML, strlen(INDEX_HTML));
}

/* 视频流处理函数 */
static esp_err_t stream_handler(httpd_req_t *req)
{
    camera_fb_t *fb = NULL;
    char part_buf[64];
    esp_err_t res = ESP_OK;

    httpd_resp_set_type(req, _STREAM_CONTENT_TYPE);

    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    httpd_resp_set_hdr(req, "Cache-Control", "no-cache");
    httpd_resp_set_hdr(req, "Pragma", "no-cache");

    while (1)
    {
        fb = esp_camera_fb_get();

        if (!fb)
        {
            ESP_LOGE(TAG, "Camera capture failed");
            res = ESP_FAIL;
            break;
        }

        /* 发送 MJPEG 分隔符 */
        res = httpd_resp_send_chunk(
            req,
            _STREAM_BOUNDARY,
            strlen(_STREAM_BOUNDARY));

        if (res != ESP_OK)
        {
            esp_camera_fb_return(fb);
            break;
        }

        /* 发送 JPEG 头 */
        size_t hlen = snprintf(
            part_buf,
            sizeof(part_buf),
            _STREAM_PART,
            fb->len);

        res = httpd_resp_send_chunk(
            req,
            part_buf,
            hlen);

        if (res != ESP_OK)
        {
            esp_camera_fb_return(fb);
            break;
        }

        /* 发送 JPEG 图像数据 */
        res = httpd_resp_send_chunk(
            req,
            (const char *)fb->buf,
            fb->len);

        esp_camera_fb_return(fb);

        if (res != ESP_OK)
        {
            break;
        }
    }

    return res;
}
static esp_err_t capture_handler(httpd_req_t *req)
{
    camera_fb_t *fb = NULL;
    esp_err_t res = ESP_OK;

    fb = esp_camera_fb_get();

    if (!fb)
    {
        ESP_LOGE(TAG, "Camera capture failed");
        httpd_resp_send_500(req);
        return ESP_FAIL;
    }

    httpd_resp_set_type(req, "image/jpeg");
    httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=capture.jpg");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");

    res = httpd_resp_send(req, (const char *)fb->buf, fb->len);

    esp_camera_fb_return(fb);

    return res;
}

/* 启动 HTTP 摄像头服务器 */
void start_camera_server(void)
{
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();

    config.server_port = 80;
    config.ctrl_port = 32768;

    httpd_handle_t server = NULL;

    esp_err_t ret = httpd_start(&server, &config);

    if (ret == ESP_OK)
    {
        ESP_LOGI(TAG, "HTTP Server Started");

        httpd_uri_t index_uri = {
            .uri = "/",
            .method = HTTP_GET,
            .handler = index_handler,
            .user_ctx = NULL};

        httpd_uri_t stream_uri = {
            .uri = "/stream",
            .method = HTTP_GET,
            .handler = stream_handler,
            .user_ctx = NULL};

        httpd_uri_t capture_uri = {
            .uri = "/capture",
            .method = HTTP_GET,
            .handler = capture_handler,
            .user_ctx = NULL};

        httpd_register_uri_handler(server, &index_uri);
        httpd_register_uri_handler(server, &stream_uri);
        httpd_register_uri_handler(server, &capture_uri);

        ESP_LOGI(TAG, "Camera Stream Ready");
        ESP_LOGI(TAG, "Open browser: http://ESP32_IP/");
    }
    else
    {
        ESP_LOGE(TAG, "HTTP Server Start Failed, error: %s", esp_err_to_name(ret));
    }
}