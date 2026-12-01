#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    use std::net::SocketAddr;
    use tower_http::{services::ServeDir, trace::TraceLayer};

    let app = practice_server::api_router()
        .fallback_service(ServeDir::new("web").append_index_html_on_directories(true))
        .layer(TraceLayer::new_for_http());

    let address: SocketAddr = format!(
        "{}:{}",
        std::env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_owned()),
        std::env::var("PORT").unwrap_or_else(|_| "3000".to_owned())
    )
    .parse()?;
    let listener = tokio::net::TcpListener::bind(address).await?;
    println!("System Design Practice Suite listening on http://{address}");
    axum::serve(listener, app).await?;
    Ok(())
}
