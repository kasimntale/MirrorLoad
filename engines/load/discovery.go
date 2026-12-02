package main

import (
	"context"
	"encoding/json"
	"errors"
	"os/exec"
	"time"
)

type browserAvailability struct {
	Channel string `json:"channel"`
	Status  string `json:"status"`
}

func discoverBrowsers(script string) ([]browserAvailability, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, nodeRuntime(), workerModule(script, "discovery-cli"))
	configureBrowserProcess(cmd)
	data, err := cmd.Output()
	if err != nil || len(data) > 4096 {
		return nil, errors.New("Browser discovery unavailable; check the packaged runtime")
	}
	var result []browserAvailability
	if json.Unmarshal(data, &result) != nil || len(result) != 3 {
		return nil, errors.New("Invalid browser discovery response")
	}
	for i, c := range []string{"msedge", "chrome", "chromium"} {
		if result[i].Channel != c || (result[i].Status != "detected" && result[i].Status != "unavailable" && result[i].Status != "unsupported") {
			return nil, errors.New("Invalid browser discovery capability")
		}
	}
	return result, nil
}
