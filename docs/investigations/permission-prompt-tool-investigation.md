# Investigation: `--permission-prompt-tool stdio` Protocol

**Status:** Pending
**Created:** 2026-03-21
**Objective:** Determine the exact protocol and behavior of Claude Code's `--permission-prompt-tool stdio` flag when handling tool permission requests.

## Background

The architecture plan describes using `--permission-prompt-tool stdio` to intercept tool permission requests. The plan states Claude Code "blocks on stdin" waiting for a permission decision, and the daemon detects this via a 500ms stall. However, this behavior is **assumed, not documented or tested**.

## Investigation Plan

### Phase 1: Raw Protocol Capture

1. **Run Claude Code with permission prompts enabled:**
   ```bash
   claude -p "Create a file at /tmp/test.txt with content 'hello'" \
     --output-format stream-json \
     --input-format stream-json \
     --permission-prompt-tool stdio \
     --verbose
   ```

2. **Capture the raw stream output** to a file for analysis:
   ```bash
   claude ... 2>&1 | tee /tmp/claude-stream.json
   ```

3. **Simulate permission response:**
   - Determine what to write to stdin when a tool needs permission
   - Test both allow and deny responses
   - Document exact JSON format expected

### Phase 2: Timing Analysis

1. **Measure when stdin is actually read:**
   - Does Claude Code emit a complete `tool_use` event before waiting for stdin?
   - Does it emit a different event type when permission is needed?
   - Is there a "pause point" in the stream we can detect?

2. **Test the 500ms stall hypothesis:**
   - Record timestamps on stdout write and stdin read
   - Determine if absence of output really signals "waiting for permission"
   - Look for alternative signals (specific event type, field in JSON)

### Phase 3: Verify Against Documentation

1. **Check Claude Code release notes** — search for `permission-prompt-tool` mentions
2. **Check VS Code extension source** — how does it implement `--permission-prompt-tool stdio`?
3. **Review Claude Code `--help` output** — see if `permission-prompt-tool` is documented

## Findings

*To be filled in after investigation.*

## Recommendations for Phase 3 Implementation

- [ ] Implement primary detection via **protocol signal** (not timing heuristic)
- [ ] If timing heuristic is required, document the actual stall duration observed
- [ ] Write test case: spawn Claude Code with tool that needs permission, capture raw stream
- [ ] Document the exact stdin format for permission responses (allow/deny)

## References

- Architecture plan: Sections "Permission Detection" (lines 202–240) and "Backpressure and Slow Clients" (lines 331–361)
- Phase 3 tasks: Auto-Accept Rules + Permission Management
