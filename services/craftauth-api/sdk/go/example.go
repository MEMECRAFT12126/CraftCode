// Ejemplo de uso del SDK de CraftAuth para Go.
//
// Para probarlo en tu proyecto:
//   go mod init mi-app
//   go mod edit -require=craftauth@v0.0.0
//   go mod edit -replace=craftauth=./ruta/a/craftauth/go
//   go run example.go
package main

import (
	"fmt"

	craftauth "craftauth"
)

func main() {
	auth := craftauth.New("pk_live_TU_CLAVE_PUBLICA")

	ping, err := auth.Ping()
	if err != nil {
		fmt.Println("Error:", err)
		return
	}
	fmt.Println("API conectada:", ping["project"])

	session, err := auth.Login("ana@correo.com", "Password123")
	if err != nil {
		fmt.Println("Error:", err)
		return
	}
	fmt.Println("Sesión:", session["user"])

	result, err := auth.ActivateLicense("CA-XXXX-XXXX-XXXX-XXXX", "mi-equipo", "Windows")
	if err != nil {
		fmt.Println("Error:", err)
		return
	}
	fmt.Println("Licencia:", result["valid"])

	// Operaciones de servidor (solo desde tu backend con la clave secreta).
	// server := craftauth.New("sk_live_TU_CLAVE_SECRETA")
	// created, _ := server.CreateLicenses(craftauth.CreateLicenseOptions{
	// 	Plan: "pro", Category: "subscription", MaxActivations: craftauth.Ptr(3), Count: 5,
	// })
	// fmt.Println(created["licenses"])
}
