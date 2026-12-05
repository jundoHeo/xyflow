// Fictional source used only to exercise the code-flow-map data contract.
struct Frame {
    int value;
};

bool Save(const Frame& frame); // External implementation is outside this scope.

class Pipeline {
public:
    bool Process(Frame input) {
        if (input.value < 0) {
            return false;
        }
        Frame normalized = Normalize(input);
        return Save(normalized);
    }

private:
    Frame Normalize(Frame frame) {
        frame.value *= 2;
        return frame;
    }
};
