"""CraftAuth SDK para Python 3.8+ (sin dependencias externas).

- Clave pública (pk_live_...): para apps y webs. Solo llamadas de cliente.
- Clave secreta (sk_live_...): solo para tu servidor. Permite crear licencias y usuarios.

Ejemplo:
    from craftauth import CraftAuth

    auth = CraftAuth(api_key="pk_live_...")
    resultado = auth.login("ana@correo.com", "Password123")
    print(resultado["token"])
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any, Dict, Optional

DEFAULT_API_URL = "https://craftauth-api-production.bddjf00.workers.dev"


class CraftAuthError(Exception):
    """Error devuelto por CraftAuth o por la conexión."""

    def __init__(self, message: str, status: int = 0, code: str = "", body: Any = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.body = body


class CraftAuth:
    def __init__(
        self,
        api_key: str,
        secret_key: str = "",
        api_url: str = DEFAULT_API_URL,
        timeout: float = 20.0,
    ) -> None:
        if not api_key:
            raise ValueError("api_key es obligatorio (pk_live_... o sk_live_...)")
        if not api_url:
            raise ValueError("api_url es obligatorio")
        self.api_url = api_url.rstrip("/")
        self.api_key = api_key
        self.secret_key = secret_key or (api_key if api_key.startswith("sk_") else "")
        self.timeout = timeout

    # ---------- Interno ----------

    def _request(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        token: Optional[str] = None,
        key: Optional[str] = None,
    ) -> Any:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        request = urllib.request.Request(self.api_url + path, data=data, method=method)
        request.add_header("Accept", "application/json")
        request.add_header("User-Agent", "CraftAuth-Python-SDK/1.0")
        if data is not None:
            request.add_header("Content-Type", "application/json")
        request.add_header("x-api-key", key or self.api_key)
        if token:
            request.add_header("Authorization", "Bearer " + token)

        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode("utf-8")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            raw = error.read().decode("utf-8", errors="replace")
            payload: Any = None
            try:
                payload = json.loads(raw) if raw else None
            except json.JSONDecodeError:
                payload = None
            code = payload.get("code", "") if isinstance(payload, dict) else ""
            message = payload.get("error") if isinstance(payload, dict) else None
            raise CraftAuthError(message or f"CraftAuth respondió HTTP {error.code}", error.code, code, payload) from None
        except urllib.error.URLError as error:
            raise CraftAuthError(f"No se pudo conectar con CraftAuth: {error.reason}", 0, "network_error", None) from None
        except TimeoutError:
            raise CraftAuthError("CraftAuth tardó demasiado en responder.", 0, "timeout", None) from None

    def _require_secret(self) -> str:
        if not self.secret_key:
            raise CraftAuthError(
                "Esta operación necesita la clave secreta sk_live_... (secret_key).",
                0,
                "secret_key_required",
            )
        return self.secret_key

    # ---------- Cliente (pk_live_... o sk_live_...) ----------

    def ping(self) -> Dict[str, Any]:
        """Comprueba la conexión con la API y devuelve el proyecto."""
        return self._request("GET", "/v1/client/ping")

    def register(self, email: str, password: str, name: Optional[str] = None) -> Dict[str, Any]:
        """Crea un usuario final y devuelve {user, token, token_type, expires_at}."""
        body: Dict[str, Any] = {"email": email, "password": password}
        if name:
            body["name"] = name
        return self._request("POST", "/v1/client/register", body)

    def login(self, email: str, password: str) -> Dict[str, Any]:
        """Inicia sesión de un usuario final y devuelve {user, token, token_type, expires_at}."""
        return self._request("POST", "/v1/client/login", {"email": email, "password": password})

    def me(self, token: str) -> Dict[str, Any]:
        """Devuelve {user} para el token cau_... indicado."""
        return self._request("GET", "/v1/client/me", token=token)

    def logout(self, token: str) -> None:
        """Cierra la sesión del token cau_... indicado."""
        self._request("POST", "/v1/client/logout", token=token)

    def validate_license(self, license_key: str, device_id: Optional[str] = None) -> Dict[str, Any]:
        """Valida una licencia sin activarla: {valid, license, activated, activation} o {valid: false, reason}."""
        body: Dict[str, Any] = {"license_key": license_key}
        if device_id:
            body["device_id"] = device_id
        return self._request("POST", "/v1/client/license/validate", body)

    def activate_license(
        self, license_key: str, device_id: Optional[str] = None, device_name: Optional[str] = None
    ) -> Dict[str, Any]:
        """Activa una licencia en un dispositivo: {valid, license, activation}."""
        body: Dict[str, Any] = {"license_key": license_key}
        if device_id:
            body["device_id"] = device_id
        if device_name:
            body["device_name"] = device_name
        return self._request("POST", "/v1/client/license/activate", body)

    def deactivate_license(self, license_key: str, device_id: Optional[str] = None) -> Dict[str, Any]:
        """Libera una activación de un dispositivo: {ok, deactivated}."""
        body: Dict[str, Any] = {"license_key": license_key}
        if device_id:
            body["device_id"] = device_id
        return self._request("POST", "/v1/client/license/deactivate", body)

    # ---------- Servidor (sk_live_...) ----------

    def project(self) -> Dict[str, Any]:
        """Devuelve {project} con contadores de licencias y usuarios."""
        return self._request("GET", "/v1/server/project", key=self._require_secret())

    def list_licenses(self) -> Dict[str, Any]:
        """Lista las licencias del proyecto: {licenses: [...]}."""
        return self._request("GET", "/v1/server/licenses", key=self._require_secret())

    def create_licenses(
        self,
        plan: str = "standard",
        max_activations: int = 1,
        count: int = 1,
        expires_at: Optional[int] = None,
        note: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Crea una o varias licencias: {licenses: [...]}."""
        body: Dict[str, Any] = {"plan": plan, "max_activations": max_activations, "count": count}
        if expires_at is not None:
            body["expires_at"] = expires_at
        if note:
            body["note"] = note
        return self._request("POST", "/v1/server/licenses", body, key=self._require_secret())

    def update_license(self, license_id: str, **fields: Any) -> Dict[str, Any]:
        """Modifica una licencia. Campos: status, plan, max_activations, expires_at, note."""
        body: Dict[str, Any] = {key: value for key, value in fields.items() if value is not None}
        return self._request("PATCH", f"/v1/server/licenses/{license_id}", body, key=self._require_secret())

    def revoke_license(self, license_id: str) -> Dict[str, Any]:
        return self.update_license(license_id, status="revoked")

    def reactivate_license(self, license_id: str) -> Dict[str, Any]:
        return self.update_license(license_id, status="active")

    def reset_license(self, license_id: str) -> Dict[str, Any]:
        """Libera todas las activaciones de una licencia: {ok, deactivated}."""
        return self._request("POST", f"/v1/server/licenses/{license_id}/reset", key=self._require_secret())

    def list_activations(self, license_id: str) -> Dict[str, Any]:
        """Lista las activaciones de una licencia: {activations: [...]}."""
        return self._request("GET", f"/v1/server/licenses/{license_id}/activations", key=self._require_secret())

    def delete_license(self, license_id: str) -> Dict[str, Any]:
        """Elimina una licencia y sus activaciones."""
        return self._request("DELETE", f"/v1/server/licenses/{license_id}", key=self._require_secret())

    def list_users(self) -> Dict[str, Any]:
        """Lista los usuarios finales del proyecto: {users: [...]}."""
        return self._request("GET", "/v1/server/users", key=self._require_secret())

    def create_user(self, email: str, password: str, name: Optional[str] = None) -> Dict[str, Any]:
        """Crea un usuario final con correo y contraseña: {user}."""
        body: Dict[str, Any] = {"email": email, "password": password}
        if name:
            body["name"] = name
        return self._request("POST", "/v1/server/users", body, key=self._require_secret())

    def set_user_banned(self, user_id: str, banned: bool = True) -> Dict[str, Any]:
        """Bloquea o desbloquea a un usuario final: {user}."""
        return self._request(
            "PATCH", f"/v1/server/users/{user_id}", {"banned": bool(banned)}, key=self._require_secret()
        )

    def rename_user(self, user_id: str, name: Optional[str]) -> Dict[str, Any]:
        """Cambia el nombre de un usuario final: {user}."""
        return self._request("PATCH", f"/v1/server/users/{user_id}", {"name": name}, key=self._require_secret())

    def delete_user(self, user_id: str) -> Dict[str, Any]:
        """Elimina un usuario final y cierra todas sus sesiones."""
        return self._request("DELETE", f"/v1/server/users/{user_id}", key=self._require_secret())


__all__ = ["CraftAuth", "CraftAuthError", "DEFAULT_API_URL"]
