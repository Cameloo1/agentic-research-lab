#include <filesystem>
#include <iostream>
#include <string>

namespace fs = std::filesystem;

static bool is_inside(const fs::path& root, const fs::path& candidate) {
    const auto normalized_root = fs::weakly_canonical(root);
    const auto normalized_candidate = fs::weakly_canonical(root / candidate);
    auto root_it = normalized_root.begin();
    auto candidate_it = normalized_candidate.begin();
    for (; root_it != normalized_root.end(); ++root_it, ++candidate_it) {
        if (candidate_it == normalized_candidate.end() || *root_it != *candidate_it) {
            return false;
        }
    }
    return true;
}

int main(int argc, char** argv) {
    if (argc != 3) {
        std::cerr << "usage: arl-pathguard <root> <candidate>\n";
        return 2;
    }
    const fs::path root(argv[1]);
    const fs::path candidate(argv[2]);
    if (is_inside(root, candidate)) {
        std::cout << "allowed\n";
        return 0;
    }
    std::cout << "blocked\n";
    return 1;
}

