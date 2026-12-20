use std::fmt;

/// Errors produced by craft-hex-core.
#[derive(Debug)]
pub enum HexError {
    /// I/O failure talking to the discovery file or the local API socket.
    Io(std::io::Error),
    /// Response or discovery data did not parse or failed validation.
    Json(serde_json::Error),
    /// The discovery document exists but is unusable (wrong shape/version).
    Discovery(String),
    /// Hex is not reachable (not running, or the endpoint refused).
    Unavailable(String),
    /// The request is well-formed but this Hex build cannot answer it.
    Unsupported(String),
    /// HTTP status outside the documented contract for that route.
    UnexpectedStatus { status: u16, body: String },
    /// The response body could not be interpreted as the expected payload.
    InvalidResponse(String),
}

impl fmt::Display for HexError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            HexError::Io(source) => write!(f, "i/o error: {source}"),
            HexError::Json(source) => write!(f, "JSON error: {source}"),
            HexError::Discovery(message) => write!(f, "invalid Hex discovery data: {message}"),
            HexError::Unavailable(message) => write!(f, "Hex is unreachable: {message}"),
            HexError::Unsupported(message) => write!(f, "unsupported by this Hex build: {message}"),
            HexError::UnexpectedStatus { status, body } => {
                let excerpt: String = body.chars().take(200).collect();
                write!(f, "unexpected HTTP status {status}: {excerpt}")
            }
            HexError::InvalidResponse(message) => write!(f, "invalid response from Hex: {message}"),
        }
    }
}

impl std::error::Error for HexError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            HexError::Io(source) => Some(source),
            HexError::Json(source) => Some(source),
            _ => None,
        }
    }
}

impl From<std::io::Error> for HexError {
    fn from(source: std::io::Error) -> Self {
        HexError::Io(source)
    }
}

impl From<serde_json::Error> for HexError {
    fn from(source: serde_json::Error) -> Self {
        HexError::Json(source)
    }
}
