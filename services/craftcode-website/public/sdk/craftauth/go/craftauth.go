// CraftAuth SDK para Go 1.18+ (solo biblioteca estándar).
// Clave pública pk_live_... para apps; clave secreta sk_live_... solo en el servidor.
package craftauth

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const DefaultAPIURL = "https://craftauth-api-production.bddjf00.workers.dev"

// Error devuelve el estado HTTP y el código de error de CraftAuth.
type Error struct {
	Status  int
	Code    string
	Message string
	Body    map[string]any
}

func (e *Error) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("%s (%s)", e.Message, e.Code)
	}
	return e.Message
}

type Client struct {
	APIURL    string
	APIKey    string
	SecretKey string
	HTTP      *http.Client
}

// New crea un cliente con la URL de producción. Si apiKey empieza por sk_, también sirve para el servidor.
func New(apiKey string) *Client {
	return NewWithOptions(DefaultAPIURL, apiKey, "")
}

// NewWithOptions permite cambiar la URL de la API y pasar la clave secreta por separado.
func NewWithOptions(apiURL, apiKey, secretKey string) *Client {
	if strings.TrimSpace(apiURL) == "" {
		apiURL = DefaultAPIURL
	}
	if secretKey == "" && strings.HasPrefix(apiKey, "sk_") {
		secretKey = apiKey
	}
	return &Client{
		APIURL:    strings.TrimRight(apiURL, "/"),
		APIKey:    apiKey,
		SecretKey: secretKey,
		HTTP:      &http.Client{Timeout: 20 * time.Second},
	}
}

func (c *Client) requireSecret() (string, error) {
	if c.SecretKey == "" {
		return "", &Error{Code: "secret_key_required", Message: "Esta operación necesita la clave secreta sk_live_..."}
	}
	return c.SecretKey, nil
}

func (c *Client) request(method, path string, body any, token, key string) (map[string]any, error) {
	var reader io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, &Error{Code: "encode_error", Message: err.Error()}
		}
		reader = bytes.NewReader(encoded)
	}
	req, err := http.NewRequest(method, c.APIURL+path, reader)
	if err != nil {
		return nil, &Error{Code: "request_error", Message: err.Error()}
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if key != "" {
		req.Header.Set("x-api-key", key)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	httpClient := c.HTTP
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 20 * time.Second}
	}
	res, err := httpClient.Do(req)
	if err != nil {
		return nil, &Error{Code: "network_error", Message: "No se pudo conectar con CraftAuth. Revisa tu conexión."}
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNoContent {
		return nil, nil
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return nil, &Error{Status: res.StatusCode, Code: "read_error", Message: err.Error()}
	}
	var data map[string]any
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &data)
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		message := fmt.Sprintf("CraftAuth respondió HTTP %d", res.StatusCode)
		code := ""
		if data != nil {
			if value, ok := data["error"].(string); ok && value != "" {
				message = value
			}
			if value, ok := data["code"].(string); ok {
				code = value
			}
		}
		return nil, &Error{Status: res.StatusCode, Code: code, Message: message, Body: data}
	}
	if data == nil {
		data = map[string]any{}
	}
	return data, nil
}

func escape(value string) string {
	return strings.ReplaceAll(url.QueryEscape(value), "+", "%20")
}

// ---------- Cliente ----------

func (c *Client) Ping() (map[string]any, error) {
	return c.request(http.MethodGet, "/v1/client/ping", nil, "", c.APIKey)
}

func (c *Client) Register(email, password, name string) (map[string]any, error) {
	body := map[string]any{"email": email, "password": password}
	if name != "" {
		body["name"] = name
	}
	return c.request(http.MethodPost, "/v1/client/register", body, "", c.APIKey)
}

func (c *Client) Login(email, password string) (map[string]any, error) {
	return c.request(http.MethodPost, "/v1/client/login", map[string]any{"email": email, "password": password}, "", c.APIKey)
}

func (c *Client) Me(token string) (map[string]any, error) {
	return c.request(http.MethodGet, "/v1/client/me", nil, token, c.APIKey)
}

func (c *Client) Logout(token string) error {
	_, err := c.request(http.MethodPost, "/v1/client/logout", nil, token, c.APIKey)
	return err
}

func (c *Client) ValidateLicense(licenseKey, deviceID string) (map[string]any, error) {
	body := map[string]any{"license_key": licenseKey}
	if deviceID != "" {
		body["device_id"] = deviceID
	}
	return c.request(http.MethodPost, "/v1/client/license/validate", body, "", c.APIKey)
}

func (c *Client) ActivateLicense(licenseKey, deviceID, deviceName string) (map[string]any, error) {
	body := map[string]any{"license_key": licenseKey}
	if deviceID != "" {
		body["device_id"] = deviceID
	}
	if deviceName != "" {
		body["device_name"] = deviceName
	}
	return c.request(http.MethodPost, "/v1/client/license/activate", body, "", c.APIKey)
}

func (c *Client) DeactivateLicense(licenseKey, deviceID string) (map[string]any, error) {
	body := map[string]any{"license_key": licenseKey}
	if deviceID != "" {
		body["device_id"] = deviceID
	}
	return c.request(http.MethodPost, "/v1/client/license/deactivate", body, "", c.APIKey)
}

// ---------- Servidor ----------

func (c *Client) serverRequest(method, path string, body any) (map[string]any, error) {
	secret, err := c.requireSecret()
	if err != nil {
		return nil, err
	}
	return c.request(method, path, body, "", secret)
}

func (c *Client) Project() (map[string]any, error) {
	return c.serverRequest(http.MethodGet, "/v1/server/project", nil)
}

func (c *Client) ListLicenses() (map[string]any, error) {
	return c.serverRequest(http.MethodGet, "/v1/server/licenses", nil)
}

// CreateLicenseOptions son los campos admitidos al crear licencias.
// Categorías: standard, trial, pro, enterprise, lifetime, subscription, education, internal, beta.
type CreateLicenseOptions struct {
	Plan           string `json:"plan,omitempty"`
	Category       string `json:"category,omitempty"`
	MaxActivations *int   `json:"max_activations,omitempty"`
	ExpiresAt      *int64 `json:"expires_at,omitempty"`
	Note           string `json:"note,omitempty"`
	Count          int    `json:"count,omitempty"`
}

// Ptr devuelve un puntero a v para campos opcionales.
func Ptr[T any](v T) *T { return &v }

func (c *Client) CreateLicenses(options CreateLicenseOptions) (map[string]any, error) {
	return c.serverRequest(http.MethodPost, "/v1/server/licenses", options)
}

func (c *Client) UpdateLicense(licenseID string, patch map[string]any) (map[string]any, error) {
	return c.serverRequest(http.MethodPatch, "/v1/server/licenses/"+escape(licenseID), patch)
}

func (c *Client) RevokeLicense(licenseID string) (map[string]any, error) {
	return c.UpdateLicense(licenseID, map[string]any{"status": "revoked"})
}

func (c *Client) ReactivateLicense(licenseID string) (map[string]any, error) {
	return c.UpdateLicense(licenseID, map[string]any{"status": "active"})
}

func (c *Client) ResetLicense(licenseID string) (map[string]any, error) {
	return c.serverRequest(http.MethodPost, "/v1/server/licenses/"+escape(licenseID)+"/reset", nil)
}

func (c *Client) ListActivations(licenseID string) (map[string]any, error) {
	return c.serverRequest(http.MethodGet, "/v1/server/licenses/"+escape(licenseID)+"/activations", nil)
}

func (c *Client) DeleteLicense(licenseID string) (map[string]any, error) {
	return c.serverRequest(http.MethodDelete, "/v1/server/licenses/"+escape(licenseID), nil)
}

func (c *Client) ListUsers() (map[string]any, error) {
	return c.serverRequest(http.MethodGet, "/v1/server/users", nil)
}

func (c *Client) CreateUser(email, password, name string) (map[string]any, error) {
	body := map[string]any{"email": email, "password": password}
	if name != "" {
		body["name"] = name
	}
	return c.serverRequest(http.MethodPost, "/v1/server/users", body)
}

func (c *Client) SetUserBanned(userID string, banned bool) (map[string]any, error) {
	return c.serverRequest(http.MethodPatch, "/v1/server/users/"+escape(userID), map[string]any{"banned": banned})
}

func (c *Client) RenameUser(userID, name string) (map[string]any, error) {
	return c.serverRequest(http.MethodPatch, "/v1/server/users/"+escape(userID), map[string]any{"name": name})
}

func (c *Client) DeleteUser(userID string) (map[string]any, error) {
	return c.serverRequest(http.MethodDelete, "/v1/server/users/"+escape(userID), nil)
}
