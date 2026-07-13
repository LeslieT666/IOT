#include <windows.h>
#include <conio.h>

#include <chrono>
#include <cstdlib>
#include <ctime>
#include <deque>
#include <iostream>
#include <string>
#include <thread>

struct Point {
    int x;
    int y;
};

bool operator==(const Point& a, const Point& b) {
    return a.x == b.x && a.y == b.y;
}

enum class Direction { Up, Down, Left, Right };

class SnakeGame {
public:
    SnakeGame() : snake_{{width_ / 2, height_ / 2}, {width_ / 2 - 1, height_ / 2}},
                  direction_(Direction::Right), score_(0), gameOver_(false), paused_(false) {
        std::srand(static_cast<unsigned int>(std::time(nullptr)));
        placeFood();
    }

    void run() {
        setupConsole();
        while (!gameOver_) {
            readInput();
            if (!paused_) {
                update();
            }
            draw();
            std::this_thread::sleep_for(std::chrono::milliseconds(speedMs()));
        }
        draw();
        std::cout << "\nGame over! Final score: " << score_ << "\n";
        std::cout << "Press any key to exit...";
        _getch();
    }

private:
    static constexpr int width_ = 36;
    static constexpr int height_ = 20;
    std::deque<Point> snake_;
    Point food_{};
    Direction direction_;
    int score_;
    bool gameOver_;
    bool paused_;

    void setupConsole() {
        SetConsoleTitleA("C++ Snake Game");
        HANDLE output = GetStdHandle(STD_OUTPUT_HANDLE);
        CONSOLE_CURSOR_INFO cursor{};
        GetConsoleCursorInfo(output, &cursor);
        cursor.bVisible = FALSE;
        SetConsoleCursorInfo(output, &cursor);
        system("cls");
    }

    int speedMs() const {
        int delay = 130 - score_ * 3;
        return delay < 45 ? 45 : delay;
    }

    bool occupiesSnake(const Point& p) const {
        for (const auto& part : snake_) {
            if (part == p) return true;
        }
        return false;
    }

    void placeFood() {
        do {
            food_ = {1 + std::rand() % (width_ - 2), 1 + std::rand() % (height_ - 2)};
        } while (occupiesSnake(food_));
    }

    void readInput() {
        if (!_kbhit()) return;
        int key = _getch();
        if (key == 0 || key == 224) key = _getch();

        if ((key == 'w' || key == 'W' || key == 72) && direction_ != Direction::Down)
            direction_ = Direction::Up;
        else if ((key == 's' || key == 'S' || key == 80) && direction_ != Direction::Up)
            direction_ = Direction::Down;
        else if ((key == 'a' || key == 'A' || key == 75) && direction_ != Direction::Right)
            direction_ = Direction::Left;
        else if ((key == 'd' || key == 'D' || key == 77) && direction_ != Direction::Left)
            direction_ = Direction::Right;
        else if (key == 'p' || key == 'P' || key == ' ')
            paused_ = !paused_;
        else if (key == 27 || key == 'q' || key == 'Q')
            gameOver_ = true;
    }

    void update() {
        Point next = snake_.front();
        switch (direction_) {
            case Direction::Up:    --next.y; break;
            case Direction::Down:  ++next.y; break;
            case Direction::Left:  --next.x; break;
            case Direction::Right: ++next.x; break;
        }

        if (next.x <= 0 || next.x >= width_ - 1 || next.y <= 0 || next.y >= height_ - 1) {
            gameOver_ = true;
            return;
        }

        const bool ateFood = next == food_;
        if (!ateFood) snake_.pop_back();
        if (occupiesSnake(next)) {
            gameOver_ = true;
            return;
        }

        snake_.push_front(next);
        if (ateFood) {
            ++score_;
            placeFood();
        }
    }

    void draw() const {
        HANDLE output = GetStdHandle(STD_OUTPUT_HANDLE);
        SetConsoleCursorPosition(output, {0, 0});
        std::string screen;
        screen.reserve((width_ + 1) * height_ + 100);

        for (int y = 0; y < height_; ++y) {
            for (int x = 0; x < width_; ++x) {
                Point here{x, y};
                char cell = ' ';
                if (x == 0 || x == width_ - 1 || y == 0 || y == height_ - 1)
                    cell = '#';
                else if (here == snake_.front())
                    cell = 'O';
                else if (here == food_)
                    cell = '*';
                else {
                    for (std::size_t i = 1; i < snake_.size(); ++i) {
                        if (here == snake_[i]) {
                            cell = 'o';
                            break;
                        }
                    }
                }
                screen += cell;
            }
            screen += '\n';
        }
        screen += "Score: " + std::to_string(score_);
        screen += "   WASD/Arrow keys: move   P/Space: pause   Q/Esc: quit";
        if (paused_) screen += "   [PAUSED]";
        std::cout << screen << std::flush;
    }
};

int main() {
    SnakeGame game;
    game.run();
    return 0;
}
