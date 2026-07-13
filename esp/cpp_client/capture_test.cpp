#include <windows.h>
#include <wininet.h>

#include <iostream>
#include <fstream>
#include <vector>
#include <string>

int main()
{
    // 改成你 ESP32 当前的 IP
    std::string url = "http://192.168.43.85/capture";
    std::string save_path = "capture.jpg";

    HINTERNET hInternet = InternetOpenA(
        "ESP32CaptureClient",
        INTERNET_OPEN_TYPE_DIRECT,
        NULL,
        NULL,
        0
    );

    if (!hInternet)
    {
        std::cout << "InternetOpen failed" << std::endl;
        return -1;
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
        std::cout << "InternetOpenUrl failed" << std::endl;
        InternetCloseHandle(hInternet);
        return -1;
    }

    std::vector<unsigned char> image_data;
    char buffer[4096];
    DWORD bytes_read = 0;

    while (InternetReadFile(hUrl, buffer, sizeof(buffer), &bytes_read) && bytes_read > 0)
    {
        image_data.insert(image_data.end(), buffer, buffer + bytes_read);
    }

    InternetCloseHandle(hUrl);
    InternetCloseHandle(hInternet);

    if (image_data.empty())
    {
        std::cout << "No image data received" << std::endl;
        return -1;
    }

    std::ofstream file(save_path, std::ios::binary);

    if (!file.is_open())
    {
        std::cout << "Failed to open file" << std::endl;
        return -1;
    }

    file.write(reinterpret_cast<const char*>(image_data.data()), image_data.size());
    file.close();

    std::cout << "Capture success!" << std::endl;
    std::cout << "Saved to: " << save_path << std::endl;
    std::cout << "Image size: " << image_data.size() << " bytes" << std::endl;

    return 0;
}