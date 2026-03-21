package buildinfo

import "fmt"

// Set via ldflags: -X github.com/cjthompson/claude-manager/internal/buildinfo.buildTime=...
var buildTime = "dev"

func Version() string {
	return fmt.Sprintf("clauded (built %s)", buildTime)
}
