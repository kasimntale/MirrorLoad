package main

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"time"
)

// Config contains service settings only; no target or load-generation settings.
type Config struct {
	Port            int `json:"port"`
	ShutdownSeconds int `json:"shutdownSeconds"`
}

func loadConfig(filename string) (Config, error) {
	c := Config{ShutdownSeconds: 5}
	if filename == "" {
		return c, nil
	}
	f, err := os.Open(filename)
	if err != nil {
		return c, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return c, err
	}
	if info.Size() > 8192 {
		return c, errors.New("configuration exceeds size limit")
	}
	d := json.NewDecoder(io.LimitReader(f, 8193))
	d.DisallowUnknownFields()
	parsed := &c
	if err = d.Decode(&parsed); err != nil {
		return c, err
	}
	if parsed == nil {
		return c, errors.New("configuration must be an object")
	}
	var extra any
	if d.Decode(&extra) != io.EOF {
		return c, errors.New("configuration must contain one JSON object")
	}
	if c.Port < 0 || c.Port > 65535 || c.ShutdownSeconds < 1 || c.ShutdownSeconds > 10 {
		return c, errors.New("invalid coordinator configuration")
	}
	return c, nil
}

func (c Config) shutdownTimeout() time.Duration {
	return time.Duration(c.ShutdownSeconds) * time.Second
}
