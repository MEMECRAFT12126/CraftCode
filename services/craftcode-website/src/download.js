// Download flow used by the download page: resolves the manifest, verifies the
// SHA-256 of chunked installers and starts the download.

const installerButton = document.querySelector("#download-button")
const portableButton = document.querySelector("#portable-button")
const status = document.querySelector("#download-status")
const checksums = document.querySelector("#download-checksums")
const installerFallback = __CRAFTCODE_DOWNLOAD_URL__
const portableFallback = __CRAFTCODE_PORTABLE_URL__
const ACCOUNT_API = __ACCOUNT_API_URL__

// Cuenta cada descarga en el panel de administrador. Si falla, la descarga sigue igual.
function recordDownload(source) {
  try {
    void fetch(`${ACCOUNT_API}/downloads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* sin contador */
  }
}

function preventDisabled(button) {
  button?.addEventListener("click", (event) => {
    if (button.getAttribute("aria-disabled") === "true") event.preventDefault()
  })
}

function disableInstaller() {
  if (!installerButton || !status) return
  installerButton.setAttribute("aria-disabled", "true")
  installerButton.removeAttribute("download")
  installerButton.href = "/descargar"
  status.textContent = "La descarga no está disponible en este momento."
}

function hidePortable() {
  if (portableButton) portableButton.hidden = true
}

function showChecksum(label, hash) {
  if (!checksums || !hash) return
  const line = document.createElement("p")
  line.textContent = `${label} · SHA-256 ${hash}`
  checksums.append(line)
}

async function downloadChunked(data) {
  status.textContent = "Descargando instalador... 0%"
  try {
    const total = data.parts.reduce((sum, part) => sum + part.size, 0)
    const bytes = new Uint8Array(total)
    let offset = 0

    for (const part of data.parts) {
      const response = await fetch(part.url, { cache: "no-store" })
      if (!response.ok) throw new Error(`No se pudo descargar una parte (${response.status})`)
      const buffer = new Uint8Array(await response.arrayBuffer())
      if (buffer.byteLength !== part.size) throw new Error("Tamaño de parte incorrecto")
      bytes.set(buffer, offset)
      offset += buffer.byteLength
      status.textContent = `Descargando instalador... ${Math.round((offset / total) * 100)}%`
    }

    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
    const hash = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("")
    if (data.installerSha256 && hash !== data.installerSha256) throw new Error("La suma de verificación no coincide")

    const blob = new Blob([bytes], { type: "application/octet-stream" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "CraftCode-win-x64.exe"
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    status.textContent = "Descarga completa · Instalador listo"
  } catch (error) {
    status.textContent = `No se pudo descargar: ${error.message}`
  }
}

export async function initDownload() {
  if (!installerButton || !status) return

  installerButton.href = installerFallback
  portableButton.href = portableFallback

  preventDisabled(installerButton)
  preventDisabled(portableButton)

  installerButton.addEventListener(
    "click",
    () => {
      if (installerButton.getAttribute("aria-disabled") !== "true") recordDownload("web")
    },
    true,
  )
  portableButton.addEventListener(
    "click",
    () => {
      if (portableButton.getAttribute("aria-disabled") !== "true") recordDownload("web-portable")
    },
    true,
  )

  try {
    const response = await fetch("/downloads/available.json", { cache: "no-store" })
    if (!response.ok) {
      disableInstaller()
      hidePortable()
      return
    }

    const data = await response.json()
    if (!data.available) {
      disableInstaller()
    } else {
      installerButton.href = data.url || installerFallback
      installerButton.removeAttribute("aria-disabled")
    }

    if (data.portableAvailable && data.portableUrl) {
      portableButton.href = data.portableUrl
      portableButton.removeAttribute("aria-disabled")
      portableButton.hidden = false
    } else {
      hidePortable()
    }

    if (checksums) {
      checksums.replaceChildren()
      showChecksum("Instalador", data.installerSha256)
      showChecksum("Portable", data.portableSha256)
    }

    if (data.chunked && data.parts?.length) {
      installerButton.addEventListener("click", (event) => {
        event.preventDefault()
        void downloadChunked(data)
      })
      installerButton.href = "/descargar"
      installerButton.removeAttribute("download")
    }

    const versionNote = data.version ? ` · versión ${data.version}` : ""
    if (data.available && data.portableAvailable) status.textContent = `Descarga${versionNote} · Instalador y versión portable listos`
    else if (data.available) status.textContent = `Descarga${versionNote} · Instalador listo`
    else if (data.portableAvailable) status.textContent = `Descarga${versionNote} · Versión portable lista`
  } catch {
    disableInstaller()
    hidePortable()
  }
}
