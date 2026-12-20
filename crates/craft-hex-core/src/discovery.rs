//! Discovery of a running Hex instance through its owner-only
//! `local-api.json` file (port, bearer token, API version and pid).

use std::env;
use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

use crate::error::HexError;

/// The API version this client speaks. Hex 3.x publishes `2`.
pub const SUPPORTED_API_VERSION: &str = "2";

/// Parsed contents of `local-api.json`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscoveryDocument {
    /// Loopback TCP port Hex is listening on.
    pub port: u16,
    /// Bearer token required on every request.
    pub token: String,
    /// Hex's local API version (`apiVersion`).
    pub api_version: String,
    /// Hex process id, when advertised. Used by callers to spot stale files.
    pub pid: Option<u64>,
}

#[derive(Deserialize)]
struct RawDiscoveryDocument {
    port: u16,
    token: String,
    #[serde(rename = "apiVersion")]
    api_version: String,
    #[serde(default)]
    pid: Option<u64>,
}

/// Directory that holds `local-api.json`.
///
/// Mirrors Hex's own resolution: `HEX_APPLICATION_SUPPORT_DIR` wins, then the
/// platform default (`%APPDATA%\hex`, `~/Library/Application Support/hex`,
/// `$XDG_DATA_HOME/hex` or `~/.local/share/hex`).
pub fn data_dir() -> PathBuf {
    if let Some(custom) = env::var_os("HEX_APPLICATION_SUPPORT_DIR") {
        if !custom.is_empty() {
            return PathBuf::from(custom);
        }
    }
    data_dir_default()
}

fn data_dir_default() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(appdata) = env::var_os("APPDATA") {
            return PathBuf::from(appdata).join("hex");
        }
        return home_dir().join("AppData").join("Roaming").join("hex");
    }
    #[cfg(target_os = "macos")]
    {
        return home_dir().join("Library").join("Application Support").join("hex");
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(xdg) = env::var_os("XDG_DATA_HOME") {
            if !xdg.is_empty() {
                return PathBuf::from(xdg).join("hex");
            }
        }
        return home_dir().join(".local").join("share").join("hex");
    }
}

fn home_dir() -> PathBuf {
    env::var_os("HOME")
        .map(PathBuf::from)
        .or_else(|| env::var_os("USERPROFILE").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Absolute path of the discovery file for the current platform.
pub fn default_discovery_path() -> PathBuf {
    data_dir().join("local-api.json")
}

/// Read and validate a `local-api.json`.
pub fn read_discovery(path: &std::path::Path) -> Result<DiscoveryDocument, HexError> {
    let raw = fs::read_to_string(path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            HexError::Unavailable(format!(
                "no discovery file at {}; is Hex running?",
                path.display()
            ))
        } else {
            HexError::Io(e)
        }
    })?;
    parse_discovery(&raw)
}

/// Parse and validate discovery JSON. Split out for testing.
pub fn parse_discovery(raw: &str) -> Result<DiscoveryDocument, HexError> {
    let raw: RawDiscoveryDocument = serde_json::from_str(raw)?;
    if raw.port == 0 {
        return Err(HexError::Discovery("port is 0".into()));
    }
    let token = raw.token.trim();
    if token.is_empty() {
        return Err(HexError::Discovery("token is empty".into()));
    }
    let api_version = raw.api_version.trim().to_owned();
    if api_version != SUPPORTED_API_VERSION {
        return Err(HexError::Unsupported(format!(
            "local API version {api_version} (this build speaks {SUPPORTED_API_VERSION})"
        )));
    }
    Ok(DiscoveryDocument {
        port: raw.port,
        token: token.to_owned(),
        api_version,
        pid: raw.pid,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_valid_document() {
        let doc = parse_discovery(r#"{"port": 4242, "token": "secret", "apiVersion": "2", "pid": 1234}"#)
            .expect("should parse");
        assert_eq!(doc.port, 4242);
        assert_eq!(doc.token, "secret");
        assert_eq!(doc.api_version, "2");
        assert_eq!(doc.pid, Some(1234));
    }

    #[test]
    fn pid_is_optional() {
        let doc = parse_discovery(r#"{"port": 9, "token": "t", "apiVersion": "2"}"#).unwrap();
        assert_eq!(doc.pid, None);
    }

    #[test]
    fn rejects_wrong_api_version() {
        let err = parse_discovery(r#"{"port": 1, "token": "t", "apiVersion": "1"}"#).unwrap_err();
        assert!(matches!(err, HexError::Unsupported(_)));
    }

    #[test]
    fn rejects_empty_token() {
        let err = parse_discovery(r#"{"port": 1, "token": "   ", "apiVersion": "2"}"#).unwrap_err();
        assert!(matches!(err, HexError::Discovery(_)));
    }

    #[test]
    fn rejects_port_zero() {
        let err = parse_discovery(r#"{"port": 0, "token": "t", "apiVersion": "2"}"#).unwrap_err();
        assert!(matches!(err, HexError::Discovery(_)));
    }

    #[test]
    fn rejects_garbage() {
        assert!(parse_discovery("not json").is_err());
    }
}
