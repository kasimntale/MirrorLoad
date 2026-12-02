package runner

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"
)

// Scope is immutable once authorization is verified. Paths are exact, not prefixes.
type Scope struct {
	Origin      string   `json:"origin"`
	Environment string   `json:"environment"`
	Paths       []string `json:"paths"`
	MaxUsers    int      `json:"maxUsers"`
	MaxRPS      int      `json:"maxRps"`
	Expires     int64    `json:"expires"`
}

func Normalize(raw string, base *url.URL) (*url.URL, error) {
	if len(raw) > 2048 || strings.ContainsAny(raw, "\\\r\n\t") {
		return nil, errors.New("invalid URL")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return nil, errors.New("invalid URL")
	}
	if base != nil {
		u = base.ResolveReference(u)
	}
	u.Scheme = strings.ToLower(u.Scheme)
	u.Host = strings.ToLower(u.Host)
	if (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.Opaque != "" {
		return nil, errors.New("only absolute HTTP(S) URLs without credentials are supported")
	}
	if u.Port() == "80" && u.Scheme == "http" || u.Port() == "443" && u.Scheme == "https" {
		u.Host = u.Hostname()
		if strings.Contains(u.Host, ":") {
			u.Host = "[" + u.Host + "]"
		}
	}
	if u.Path == "" {
		u.Path = "/"
	}
	// Reject ambiguous encodings, queries and dot segments rather than granting extra scope.
	if u.RawQuery != "" || u.ForceQuery || strings.Contains(u.EscapedPath(), "%") || path.Clean(u.Path) != strings.TrimSuffix(u.Path, "/") && u.Path != "/" || strings.ContainsAny(u.Path, ";\\") {
		return nil, errors.New("queries, encoded paths and ambiguous paths are not supported")
	}
	u.Fragment = ""
	u.RawFragment = ""
	return u, nil
}
func Origin(u *url.URL) string { return u.Scheme + "://" + u.Host }
func Sensitive(p string) bool {
	p = strings.ToLower(p)
	for _, s := range []string{"logout", "signout", "delete", "remove", "payment", "checkout", "purchase", "admin", "destroy", "unsubscribe", "login", "signin", "transfer", "reset"} {
		if strings.Contains(p, s) {
			return true
		}
	}
	return false
}
func (s Scope) Validate() error {
	u, e := Normalize(s.Origin, nil)
	if e != nil || Origin(u) != s.Origin || u.Path != "/" {
		return errors.New("scope requires a canonical origin")
	}
	if s.Environment != "local-fixture" && s.Environment != "development" && s.Environment != "staging" {
		return errors.New("only local fixture, development or staging environments are supported")
	}
	if len(s.Paths) == 0 || len(s.Paths) > 128 || s.MaxUsers < 1 || s.MaxUsers > 100000 || s.MaxRPS < 1 || s.MaxRPS > 500 || s.Expires <= time.Now().Unix() || s.Expires > time.Now().Add(time.Hour).Unix() {
		return errors.New("scope limits or expiry are invalid (maximum 1 hour, 500 requests/sec)")
	}
	for _, p := range s.Paths {
		v, e := Normalize(p, u)
		if e != nil || Origin(v) != s.Origin || v.Path != p || Sensitive(p) {
			return errors.New("scope includes an unsupported or sensitive path")
		}
	}
	return nil
}
func (s Scope) Allows(u *url.URL) bool {
	n, e := Normalize(u.String(), nil)
	if e != nil || Origin(n) != s.Origin || Sensitive(n.Path) || time.Now().Unix() >= s.Expires {
		return false
	}
	for _, p := range s.Paths {
		if p == n.Path {
			return true
		}
	}
	return false
}
func publicIP(ip net.IP) bool {
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
		return false
	}
	for _, cidr := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4", "2001::/23", "2001:db8::/32", "2002::/16"} {
		_, block, _ := net.ParseCIDR(cidr)
		if block.Contains(ip) {
			return false
		}
	}
	if ip.To4() == nil {
		_, global, _ := net.ParseCIDR("2000::/3")
		return global.Contains(ip)
	}
	return true
}

// Resolve at connection time and dial the checked IP directly: no proxy or DNS rebind gap.
func Transport(origin string, fixture bool, concurrency int) *http.Transport {
	return &http.Transport{Proxy: nil, MaxIdleConns: concurrency, MaxIdleConnsPerHost: concurrency, MaxConnsPerHost: concurrency, IdleConnTimeout: 30 * time.Second, TLSHandshakeTimeout: 5 * time.Second, MaxResponseHeaderBytes: 32768,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			u, _ := url.Parse(origin)
			host, port, e := net.SplitHostPort(address)
			if e != nil || host != u.Hostname() {
				return nil, errors.New("dial destination outside scope")
			}
			want := u.Port()
			if want == "" {
				if u.Scheme == "https" {
					want = "443"
				} else {
					want = "80"
				}
			}
			if port != want {
				return nil, errors.New("port outside scope")
			}
			ips, e := net.DefaultResolver.LookupIPAddr(ctx, host)
			if e != nil || len(ips) == 0 {
				return nil, errors.New("target resolution failed")
			}
			for _, a := range ips {
				if fixture {
					if !a.IP.IsLoopback() {
						return nil, errors.New("fixture is not loopback")
					}
				} else if !publicIP(a.IP) {
					return nil, errors.New("private or special destination denied")
				}
			}
			return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, network, net.JoinHostPort(ips[0].IP.String(), port))
		}}
}
