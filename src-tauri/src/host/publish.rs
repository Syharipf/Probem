use reqwest::{redirect::Policy, Client, Method};
use std::{path::PathBuf, time::Duration};

pub(super) const SITE: &str = "https://probem.syharipf.my.id";
fn key() -> Result<String, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .ok_or("Home directory unavailable")?;
    let path = PathBuf::from(home).join(".config/probem/host.key");
    let key=std::fs::read_to_string(&path).map_err(|_|"This computer has no Pages registration key. Use a local server or configure ~/.config/probem/host.key.")?;
    let key = key.trim();
    if key.len() != 64 || !key.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("Invalid Pages registration key".into());
    }
    Ok(key.to_owned())
}

async fn change(method: Method, url: &str) -> Result<(), String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(Policy::none())
        .build()
        .map_err(|_| "Cannot create registration client")?;
    let response = client
        .request(method, format!("{SITE}/connection"))
        .bearer_auth(key()?)
        .body(url.to_owned())
        .send()
        .await
        .map_err(|_| "Cannot reach Probem Pages")?;
    if response.status().as_u16() != 204 {
        return Err(format!("Pages registration failed ({})", response.status()));
    }
    Ok(())
}
pub(super) async fn register(url: &str) -> Result<String, String> {
    change(Method::PUT, url).await?;
    Ok(SITE.to_owned())
}
pub(super) async fn unregister(url: &str) {
    let _ = change(Method::DELETE, url).await;
}

// A new tunnel can take time to resolve. A rejected anonymous read confirms
// that Pages can reach the protected workspace without consuming an invitation.
pub(super) async fn wait_for_route(url: &str) -> Result<(), String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(5))
        .redirect(Policy::none())
        .build()
        .map_err(|_| "Cannot check host connection")?;
    let host = url
        .strip_prefix("https://")
        .ok_or("Invalid tunnel address")?;
    let check = async {
        loop {
            if let Ok(res) = client
                .post(format!("{SITE}/relay/api/read?host={host}"))
                .header("Origin", SITE)
                .json(&serde_json::json!({}))
                .send()
                .await
            {
                if res.status().as_u16() == 401 {
                    return;
                }
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(90), check)
        .await
        .map_err(|_| {
            "The tunnel is not reachable from Probem Pages. Start the server again.".to_string()
        })
}
