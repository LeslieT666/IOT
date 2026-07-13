# C++ 贪吃蛇

一个无需第三方库的 Windows 控制台小游戏。

## 编译

MinGW g++：

```powershell
g++ -std=c++17 -O2 -Wall -Wextra main.cpp -o snake.exe
```

Visual Studio 开发者命令行：

```powershell
cl /std:c++17 /EHsc /O2 main.cpp /Fe:snake.exe
```

运行：

```powershell
.\snake.exe
```

## 操作

- `WASD` 或方向键：移动
- `P` 或空格：暂停/继续
- `Q` 或 `Esc`：退出
