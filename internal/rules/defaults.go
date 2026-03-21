package rules

import (
	"encoding/json"
	"os"
)

var DefaultRules = []Rule{
	{Action: ActionAccept, Tools: []string{"Read", "Glob", "Grep", "LS", "WebSearch"}},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git log*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git diff*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git status*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "go test*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "go build*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "go vet*"},
	{Action: ActionDeny, Tools: []string{"Bash"}, Pattern: "rm -rf /*"},
	{Action: ActionPrompt, Tools: []string{"Bash", "Write", "Edit"}},
}

func LoadRules(path string) ([]Rule, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return DefaultRules, nil
		}
		return nil, err
	}
	var rules []Rule
	if err := json.Unmarshal(data, &rules); err != nil {
		return nil, err
	}
	return rules, nil
}
