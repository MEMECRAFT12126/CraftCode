"""Ejemplo de uso del SDK de Python de CraftAuth.

Cambia la URL, las claves y los datos por los de tu proyecto.

    py -3 example.py
"""

from craftauth import CraftAuth, CraftAuthError

API_URL = "https://craftauth-api-production.bddjf00.workers.dev"
PUBLIC_KEY = "pk_live_TU_CLAVE_PUBLICA"
SECRET_KEY = "sk_live_TU_CLAVE_SECRETA"  # Solo en tu servidor. Nunca la pongas en una app o web pública.


def main() -> None:
    # ---------- En la app (cliente) ----------
    auth = CraftAuth(api_key=PUBLIC_KEY, api_url=API_URL)
    try:
        print("Conexión:", auth.ping())

        validation = auth.validate_license("CA-XXXX-XXXX-XXXX-XXXX", device_id="mi-equipo")
        print("Licencia válida:", validation["valid"], validation.get("reason") or validation.get("license", {}).get("plan"))

        activation = auth.activate_license("CA-XXXX-XXXX-XXXX-XXXX", device_id="mi-equipo", device_name="PC de casa")
        print("Activación:", activation["valid"], activation["license"]["activations"])

        session = auth.login("ana@correo.com", "Password123")
        print("Sesión de", session["user"]["email"])
        print("Usuario actual:", auth.me(session["token"]))
        auth.logout(session["token"])
    except CraftAuthError as error:
        print("CraftAuth:", error.status, error.code, error)

    # ---------- En tu servidor (solo con la clave secreta) ----------
    server = CraftAuth(api_key=SECRET_KEY, api_url=API_URL)
    try:
        created = server.create_licenses(plan="pro", max_activations=2, count=1, note="Cliente ejemplo")
        print("Licencia creada:", created["licenses"][0]["key"])

        user = server.create_user("nuevo@correo.com", "Password123", name="Nuevo")
        print("Usuario creado:", user["user"]["id"], user["user"]["email"])
    except CraftAuthError as error:
        print("CraftAuth (servidor):", error.status, error.code, error)


if __name__ == "__main__":
    main()
