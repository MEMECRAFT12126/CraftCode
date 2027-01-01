<?php
// CraftAuth SDK para PHP 8.0+ (extensión curl). Sin dependencias externas.
// Clave pública pk_live_... para apps; clave secreta sk_live_... solo en el servidor.

namespace CraftAuth;

use RuntimeException;

class CraftAuthException extends RuntimeException
{
    public int $status;
    public string $errorCode;
    public ?array $body;

    public function __construct(string $message, int $status = 0, string $errorCode = '', ?array $body = null)
    {
        parent::__construct($message);
        $this->status = $status;
        $this->errorCode = $errorCode;
        $this->body = $body;
    }
}

class CraftAuth
{
    private const DEFAULT_API_URL = 'https://craftauth-api-production.bddjf00.workers.dev';

    private string $apiUrl;
    private string $apiKey;
    private string $secretKey;

    public function __construct(string $apiKey, ?string $apiUrl = null, ?string $secretKey = null)
    {
        if ($apiKey === '') {
            throw new \InvalidArgumentException('apiKey es obligatorio (pk_live_... o sk_live_...)');
        }
        $this->apiUrl = rtrim($apiUrl ?: self::DEFAULT_API_URL, '/');
        $this->apiKey = $apiKey;
        $this->secretKey = $secretKey ?: (str_starts_with($apiKey, 'sk_') ? $apiKey : '');
    }

    private function requireSecret(): string
    {
        if ($this->secretKey === '') {
            throw new CraftAuthException('Esta operación necesita la clave secreta sk_live_...', 0, 'secret_key_required');
        }
        return $this->secretKey;
    }

    private function request(string $path, string $method = 'GET', ?array $body = null, ?string $token = null, ?string $key = null): ?array
    {
        $ch = curl_init($this->apiUrl . $path);
        $headers = ['Accept: application/json'];
        if ($body !== null) {
            $headers[] = 'Content-Type: application/json';
        }
        if ($key !== null && $key !== '') {
            $headers[] = 'x-api-key: ' . $key;
        }
        if ($token !== null && $token !== '') {
            $headers[] = 'Authorization: Bearer ' . $token;
        }
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_TIMEOUT => 20,
        ]);
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        }
        $raw = curl_exec($ch);
        if ($raw === false) {
            $error = curl_error($ch);
            curl_close($ch);
            throw new CraftAuthException('No se pudo conectar con CraftAuth: ' . $error, 0, 'network_error');
        }
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($status === 204) {
            return null;
        }
        $data = json_decode((string) $raw, true);
        if (!is_array($data)) {
            $data = null;
        }
        if ($status < 200 || $status >= 300) {
            $message = is_array($data) && isset($data['error']) && is_string($data['error']) ? $data['error'] : 'CraftAuth respondió HTTP ' . $status;
            $code = is_array($data) && isset($data['code']) && is_string($data['code']) ? $data['code'] : '';
            throw new CraftAuthException($message, $status, $code, $data);
        }
        return $data ?? [];
    }

    // ---------- Cliente (pk_live_... o sk_live_...) ----------

    public function ping(): array
    {
        return $this->request('/v1/client/ping', 'GET', null, null, $this->apiKey) ?? [];
    }

    public function register(string $email, string $password, ?string $name = null): array
    {
        $body = ['email' => $email, 'password' => $password];
        if ($name !== null && $name !== '') {
            $body['name'] = $name;
        }
        return $this->request('/v1/client/register', 'POST', $body, null, $this->apiKey) ?? [];
    }

    public function login(string $email, string $password): array
    {
        return $this->request('/v1/client/login', 'POST', ['email' => $email, 'password' => $password], null, $this->apiKey) ?? [];
    }

    public function me(string $token): array
    {
        return $this->request('/v1/client/me', 'GET', null, $token, $this->apiKey) ?? [];
    }

    public function logout(string $token): ?array
    {
        return $this->request('/v1/client/logout', 'POST', null, $token, $this->apiKey);
    }

    public function validateLicense(string $licenseKey, ?string $deviceId = null): array
    {
        $body = ['license_key' => $licenseKey];
        if ($deviceId !== null && $deviceId !== '') {
            $body['device_id'] = $deviceId;
        }
        return $this->request('/v1/client/license/validate', 'POST', $body, null, $this->apiKey) ?? [];
    }

    public function activateLicense(string $licenseKey, ?string $deviceId = null, ?string $deviceName = null): array
    {
        $body = ['license_key' => $licenseKey];
        if ($deviceId !== null && $deviceId !== '') {
            $body['device_id'] = $deviceId;
        }
        if ($deviceName !== null && $deviceName !== '') {
            $body['device_name'] = $deviceName;
        }
        return $this->request('/v1/client/license/activate', 'POST', $body, null, $this->apiKey) ?? [];
    }

    public function deactivateLicense(string $licenseKey, ?string $deviceId = null): array
    {
        $body = ['license_key' => $licenseKey];
        if ($deviceId !== null && $deviceId !== '') {
            $body['device_id'] = $deviceId;
        }
        return $this->request('/v1/client/license/deactivate', 'POST', $body, null, $this->apiKey) ?? [];
    }

    // ---------- Servidor (sk_live_...) ----------

    public function project(): array
    {
        return $this->request('/v1/server/project', 'GET', null, null, $this->requireSecret()) ?? [];
    }

    public function listLicenses(): array
    {
        return $this->request('/v1/server/licenses', 'GET', null, null, $this->requireSecret()) ?? [];
    }

    public function createLicenses(array $options = []): array
    {
        $body = [
            'plan' => $options['plan'] ?? 'standard',
            'category' => $options['category'] ?? 'standard',
            'max_activations' => $options['max_activations'] ?? 1,
            'count' => $options['count'] ?? 1,
        ];
        if (array_key_exists('expires_at', $options) && $options['expires_at'] !== null) {
            $body['expires_at'] = $options['expires_at'];
        }
        if (!empty($options['note'])) {
            $body['note'] = $options['note'];
        }
        return $this->request('/v1/server/licenses', 'POST', $body, null, $this->requireSecret()) ?? [];
    }

    public function updateLicense(string $licenseId, array $patch = []): array
    {
        $map = [
            'max_activations' => 'max_activations',
            'maxActivations' => 'max_activations',
            'expires_at' => 'expires_at',
            'expiresAt' => 'expires_at',
            'status' => 'status',
            'plan' => 'plan',
            'category' => 'category',
            'note' => 'note',
        ];
        $body = [];
        foreach ($patch as $key => $value) {
            if ($value === null && $key !== 'note' && $key !== 'expires_at' && $key !== 'expiresAt') {
                continue;
            }
            if (isset($map[$key])) {
                $body[$map[$key]] = $value;
            }
        }
        return $this->request('/v1/server/licenses/' . rawurlencode($licenseId), 'PATCH', $body, null, $this->requireSecret()) ?? [];
    }

    public function revokeLicense(string $licenseId): array
    {
        return $this->updateLicense($licenseId, ['status' => 'revoked']);
    }

    public function reactivateLicense(string $licenseId): array
    {
        return $this->updateLicense($licenseId, ['status' => 'active']);
    }

    public function resetLicense(string $licenseId): array
    {
        return $this->request('/v1/server/licenses/' . rawurlencode($licenseId) . '/reset', 'POST', null, null, $this->requireSecret()) ?? [];
    }

    public function listActivations(string $licenseId): array
    {
        return $this->request('/v1/server/licenses/' . rawurlencode($licenseId) . '/activations', 'GET', null, null, $this->requireSecret()) ?? [];
    }

    public function deleteLicense(string $licenseId): array
    {
        return $this->request('/v1/server/licenses/' . rawurlencode($licenseId), 'DELETE', null, null, $this->requireSecret()) ?? [];
    }

    public function listUsers(): array
    {
        return $this->request('/v1/server/users', 'GET', null, null, $this->requireSecret()) ?? [];
    }

    public function createUser(string $email, string $password, ?string $name = null): array
    {
        $body = ['email' => $email, 'password' => $password];
        if ($name !== null && $name !== '') {
            $body['name'] = $name;
        }
        return $this->request('/v1/server/users', 'POST', $body, null, $this->requireSecret()) ?? [];
    }

    public function setUserBanned(string $userId, bool $banned): array
    {
        return $this->request('/v1/server/users/' . rawurlencode($userId), 'PATCH', ['banned' => $banned], null, $this->requireSecret()) ?? [];
    }

    public function renameUser(string $userId, string $name): array
    {
        return $this->request('/v1/server/users/' . rawurlencode($userId), 'PATCH', ['name' => $name], null, $this->requireSecret()) ?? [];
    }

    public function deleteUser(string $userId): array
    {
        return $this->request('/v1/server/users/' . rawurlencode($userId), 'DELETE', null, null, $this->requireSecret()) ?? [];
    }
}
