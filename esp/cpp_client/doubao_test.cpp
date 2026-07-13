#include <windows.h>
#include <wininet.h>

#include <iostream>
#include <fstream>
#include <vector>
#include <string>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <chrono>

/*
 * 电脑端 C++ 程序
 *
 * 功能：
 * 1. 从 ESP32S3-CAM 获取 /capture 图片
 * 2. 调用豆包视觉模型判断是否有人
 * 3. 根据识别结果控制第二块 ESP32S3 音频板响声
 *
 * 编译：
 * g++ doubao_test.cpp -o doubao_test.exe -lwininet
 *
 * 运行前设置 API Key：
 * PowerShell:
 * $env:ARK_API_KEY="你的火山方舟API Key"
 */

// ===================== 需要你确认的配置 =====================

// 豆包视觉模型 Endpoint ID
static const std::string DOUBAO_MODEL = "ep-20260704164356-mssjf";

// 第一块 ESP32S3-CAM 的拍照接口
// 如果 CAM 板 IP 变了，就改这里
static const std::string CAMERA_CAPTURE_URL = "http://192.168.43.85/capture";

// 第二块 ESP32S3 音频板的接口
// 你刚才音频板 IP 是 192.168.43.215
static const std::string AUDIO_PLAY_PERSON_URL = "http://192.168.43.215/play_person";
static const std::string AUDIO_PLAY_NORMAL_URL = "http://192.168.43.215/play_normal";

// 每隔几秒识别一次
static const int LOOP_INTERVAL_SECONDS = 3;

// ============================================================

std::string base64_encode(const std::vector<unsigned char>& data)
{
    static const char table[] =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    std::string encoded;
    int val = 0;
    int valb = -6;

    for (unsigned char c : data)
    {
        val = (val << 8) + c;
        valb += 8;

        while (valb >= 0)
        {
            encoded.push_back(table[(val >> valb) & 0x3F]);
            valb -= 6;
        }
    }

    if (valb > -6)
    {
        encoded.push_back(table[((val << 8) >> (valb + 8)) & 0x3F]);
    }

    while (encoded.size() % 4)
    {
        encoded.push_back('=');
    }

    return encoded;
}

bool download_image_from_esp32(const std::string& url, std::vector<unsigned char>& image_data)
{
    image_data.clear();

    HINTERNET hInternet = InternetOpenA(
        "ESP32CaptureClient",
        INTERNET_OPEN_TYPE_DIRECT,
        NULL,
        NULL,
        0
    );

    if (!hInternet)
    {
        std::cout << "InternetOpen failed, error=" << GetLastError() << std::endl;
        return false;
    }

    HINTERNET hUrl = InternetOpenUrlA(
        hInternet,
        url.c_str(),
        NULL,
        0,
        INTERNET_FLAG_RELOAD,
        0
    );

    if (!hUrl)
    {
        std::cout << "InternetOpenUrl failed, error=" << GetLastError() << std::endl;
        InternetCloseHandle(hInternet);
        return false;
    }

    DWORD status_code = 0;
    DWORD status_size = sizeof(status_code);

    if (HttpQueryInfoA(
            hUrl,
            HTTP_QUERY_STATUS_CODE | HTTP_QUERY_FLAG_NUMBER,
            &status_code,
            &status_size,
            NULL))
    {
        if (status_code != 200)
        {
            std::cout << "Camera HTTP status code: " << status_code << std::endl;
            InternetCloseHandle(hUrl);
            InternetCloseHandle(hInternet);
            return false;
        }
    }

    char buffer[4096];
    DWORD bytes_read = 0;

    while (InternetReadFile(hUrl, buffer, sizeof(buffer), &bytes_read) && bytes_read > 0)
    {
        image_data.insert(image_data.end(), buffer, buffer + bytes_read);
    }

    InternetCloseHandle(hUrl);
    InternetCloseHandle(hInternet);

    return !image_data.empty();
}

bool save_image(const std::string& path, const std::vector<unsigned char>& image_data)
{
    std::ofstream file(path, std::ios::binary);

    if (!file.is_open())
    {
        return false;
    }

    file.write(
        reinterpret_cast<const char*>(image_data.data()),
        image_data.size()
    );

    file.close();
    return true;
}

bool send_audio_command(const std::string& url)
{
    HINTERNET hInternet = InternetOpenA(
        "AudioControlClient",
        INTERNET_OPEN_TYPE_DIRECT,
        NULL,
        NULL,
        0
    );

    if (!hInternet)
    {
        std::cout << "Audio InternetOpen failed, error=" << GetLastError() << std::endl;
        return false;
    }

    HINTERNET hUrl = InternetOpenUrlA(
        hInternet,
        url.c_str(),
        NULL,
        0,
        INTERNET_FLAG_RELOAD,
        0
    );

    if (!hUrl)
    {
        std::cout << "Audio command failed: " << url
                  << ", error=" << GetLastError() << std::endl;

        InternetCloseHandle(hInternet);
        return false;
    }

    char buffer[256];
    DWORD bytes_read = 0;

    while (InternetReadFile(hUrl, buffer, sizeof(buffer), &bytes_read) && bytes_read > 0)
    {
        // 不需要处理返回内容
    }

    InternetCloseHandle(hUrl);
    InternetCloseHandle(hInternet);

    std::cout << "Audio command sent: " << url << std::endl;
    return true;
}

bool post_to_doubao(
    const std::string& api_key,
    const std::string& model,
    const std::string& image_base64,
    std::string& response)
{
    response.clear();

    std::string host = "ark.cn-beijing.volces.com";
    std::string path = "/api/v3/chat/completions";

    std::string prompt =
    "请根据图片内容输出两行，必须严格按照以下格式："
    "状态: 有人/无人/危险"
    "播报: 一句不超过30字的中文场景播报。"
    "判断规则："
    "如果画面中出现一个或多个人，状态写有人。"
    "如果没有人，状态写无人。"
    "如果有楼梯、摔倒、火焰、明显障碍物等风险，状态写危险。"
    "不要输出其他内容。";

    std::string json =
        "{"
        "\"model\":\"" + model + "\","
        "\"messages\":["
        "{"
        "\"role\":\"user\","
        "\"content\":["
        "{"
        "\"type\":\"text\","
        "\"text\":\"" + prompt + "\""
        "},"
        "{"
        "\"type\":\"image_url\","
        "\"image_url\":{"
        "\"url\":\"data:image/jpeg;base64," + image_base64 + "\""
        "}"
        "}"
        "]"
        "}"
        "],"
        "\"max_tokens\":64"
        "}";

    HINTERNET hInternet = InternetOpenA(
        "DoubaoVisionClient",
        INTERNET_OPEN_TYPE_DIRECT,
        NULL,
        NULL,
        0
    );

    if (!hInternet)
    {
        std::cout << "Doubao InternetOpen failed, error=" << GetLastError() << std::endl;
        return false;
    }

    HINTERNET hConnect = InternetConnectA(
        hInternet,
        host.c_str(),
        INTERNET_DEFAULT_HTTPS_PORT,
        NULL,
        NULL,
        INTERNET_SERVICE_HTTP,
        0,
        0
    );

    if (!hConnect)
    {
        std::cout << "InternetConnect failed, error=" << GetLastError() << std::endl;
        InternetCloseHandle(hInternet);
        return false;
    }

    HINTERNET hRequest = HttpOpenRequestA(
        hConnect,
        "POST",
        path.c_str(),
        NULL,
        NULL,
        NULL,
        INTERNET_FLAG_SECURE | INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE,
        0
    );

    if (!hRequest)
    {
        std::cout << "HttpOpenRequest failed, error=" << GetLastError() << std::endl;
        InternetCloseHandle(hConnect);
        InternetCloseHandle(hInternet);
        return false;
    }

    DWORD timeout = 30000;

    InternetSetOptionA(hRequest, INTERNET_OPTION_CONNECT_TIMEOUT, &timeout, sizeof(timeout));
    InternetSetOptionA(hRequest, INTERNET_OPTION_SEND_TIMEOUT, &timeout, sizeof(timeout));
    InternetSetOptionA(hRequest, INTERNET_OPTION_RECEIVE_TIMEOUT, &timeout, sizeof(timeout));

    std::string headers =
        "Content-Type: application/json\r\n"
        "Accept: application/json\r\n"
        "Authorization: Bearer " + api_key + "\r\n";

    BOOL ok = HttpSendRequestA(
        hRequest,
        headers.c_str(),
        static_cast<DWORD>(headers.size()),
        (LPVOID)json.c_str(),
        static_cast<DWORD>(json.size())
    );

    if (!ok)
    {
        std::cout << "HttpSendRequest failed, error=" << GetLastError() << std::endl;

        InternetCloseHandle(hRequest);
        InternetCloseHandle(hConnect);
        InternetCloseHandle(hInternet);

        return false;
    }

    DWORD status_code = 0;
    DWORD status_code_size = sizeof(status_code);

    HttpQueryInfoA(
        hRequest,
        HTTP_QUERY_STATUS_CODE | HTTP_QUERY_FLAG_NUMBER,
        &status_code,
        &status_code_size,
        NULL
    );

    std::cout << "Doubao HTTP status code: " << status_code << std::endl;

    char buffer[4096];
    DWORD bytes_read = 0;

    while (InternetReadFile(hRequest, buffer, sizeof(buffer), &bytes_read) && bytes_read > 0)
    {
        response.append(buffer, bytes_read);
    }

    InternetCloseHandle(hRequest);
    InternetCloseHandle(hConnect);
    InternetCloseHandle(hInternet);

    return status_code == 200;
}

int main()
{
    SetConsoleOutputCP(CP_UTF8);
    SetConsoleCP(CP_UTF8);

    const char* key_env = std::getenv("ARK_API_KEY");

    if (key_env == NULL || std::strlen(key_env) == 0)
    {
        std::cout << "没有找到 ARK_API_KEY 环境变量。" << std::endl;
        std::cout << "请先在 PowerShell 里执行：" << std::endl;
        std::cout << "$env:ARK_API_KEY=\"你的火山方舟API Key\"" << std::endl;
        return -1;
    }

    std::string api_key = key_env;

    std::cout << "========== 系统启动 ==========" << std::endl;
    std::cout << "CAM 拍照接口: " << CAMERA_CAPTURE_URL << std::endl;
    std::cout << "音频 有人接口: " << AUDIO_PLAY_PERSON_URL << std::endl;
    std::cout << "音频 无人接口: " << AUDIO_PLAY_NORMAL_URL << std::endl;
    std::cout << "豆包模型: " << DOUBAO_MODEL << std::endl;
    std::cout << "每 " << LOOP_INTERVAL_SECONDS << " 秒识别一次" << std::endl;
    std::cout << "按 Ctrl + C 停止程序" << std::endl;

    while (true)
    {
        std::cout << "\n========== 新一轮识别 ==========" << std::endl;

        std::vector<unsigned char> image_data;

        std::cout << "正在从 ESP32S3-CAM 获取图片..." << std::endl;

        if (!download_image_from_esp32(CAMERA_CAPTURE_URL, image_data))
        {
            std::cout << "获取图片失败，稍后重试。" << std::endl;
            std::this_thread::sleep_for(std::chrono::seconds(LOOP_INTERVAL_SECONDS));
            continue;
        }

        std::cout << "获取成功，图片大小: " << image_data.size() << " bytes" << std::endl;

        if (save_image("capture.jpg", image_data))
        {
            std::cout << "图片已保存为 capture.jpg" << std::endl;
        }
        else
        {
            std::cout << "图片保存失败，但仍继续识别。" << std::endl;
        }

        std::cout << "正在转换 Base64..." << std::endl;

        std::string image_base64 = base64_encode(image_data);

        std::cout << "Base64 长度: " << image_base64.size() << std::endl;
        std::cout << "正在调用豆包视觉模型..." << std::endl;

        std::string response;

        if (!post_to_doubao(api_key, DOUBAO_MODEL, image_base64, response))
        {
            std::cout << "调用豆包失败，返回内容：" << std::endl;
            std::cout << response << std::endl;

            std::this_thread::sleep_for(std::chrono::seconds(LOOP_INTERVAL_SECONDS));
            continue;
        }

        std::cout << "豆包原始返回：" << std::endl;
        std::cout << response << std::endl;

        /*
         * 注意：
         * 先判断“无人”，再判断“有人”。
         * 这样可以避免一些语义误判。
         */
        if (response.find("无人") != std::string::npos ||
    response.find("没有人") != std::string::npos ||
    response.find("未发现人") != std::string::npos ||
    response.find("未发现人员") != std::string::npos ||
    response.find("未发现明显人物") != std::string::npos ||
    response.find("没有明显人物") != std::string::npos)
{
    std::cout << "最终判断：无人" << std::endl;
    send_audio_command(AUDIO_PLAY_NORMAL_URL);
}
else if (response.find("有人") != std::string::npos ||
         response.find("有一人") != std::string::npos ||
         response.find("一人") != std::string::npos ||
         response.find("一个人") != std::string::npos ||
         response.find("有人在") != std::string::npos ||
         response.find("人物") != std::string::npos ||
         response.find("人员") != std::string::npos)
{
    std::cout << "最终判断：有人" << std::endl;
    send_audio_command(AUDIO_PLAY_PERSON_URL);
}
else if (response.find("危险") != std::string::npos ||
         response.find("楼梯") != std::string::npos ||
         response.find("障碍") != std::string::npos ||
         response.find("摔倒") != std::string::npos ||
         response.find("火焰") != std::string::npos)
{
    std::cout << "最终判断：危险/需要注意" << std::endl;
    send_audio_command(AUDIO_PLAY_PERSON_URL);
}
else
{
    std::cout << "最终判断：无法明确判断，默认播放正常提示。" << std::endl;
    send_audio_command(AUDIO_PLAY_NORMAL_URL);
}

        std::cout << "等待下一轮..." << std::endl;

        std::this_thread::sleep_for(std::chrono::seconds(LOOP_INTERVAL_SECONDS));
    }

    return 0;
}