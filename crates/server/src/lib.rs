use axum::{
    body::Body,
    extract::Path,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sim_core::{curriculum, simulate, SimulationError, SimulationMetrics};
use std::collections::HashMap;

#[derive(Deserialize)]
struct SimulationRequest {
    config: HashMap<String, f64>,
}

#[derive(Serialize)]
struct ApiError {
    error: String,
}

fn error(status: StatusCode, message: impl Into<String>) -> Response<Body> {
    (
        status,
        Json(ApiError {
            error: message.into(),
        }),
    )
        .into_response()
}

async fn modules() -> Json<Vec<sim_core::ModuleDefinition>> {
    Json(curriculum())
}

async fn simulate_lab(
    Path(id): Path<String>,
    Json(request): Json<SimulationRequest>,
) -> Response<Body> {
    let config = request.config.into_iter().collect();
    match simulate(&id, &config) {
        Ok(metrics) => Json::<SimulationMetrics>(metrics).into_response(),
        Err(SimulationError::UnknownLab(message)) => error(StatusCode::NOT_FOUND, message),
        Err(problem) => error(StatusCode::BAD_REQUEST, problem.to_string()),
    }
}

pub fn api_router() -> Router {
    Router::new()
        .route("/api/health", get(|| async { "ok" }))
        .route("/api/modules", get(modules))
        .route("/api/simulate/{id}", post(simulate_lab))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::to_bytes, http::Request};
    use tower::ServiceExt;

    #[tokio::test]
    async fn curriculum_endpoint_returns_all_modules_and_labs() {
        let response = api_router()
            .oneshot(
                Request::builder()
                    .uri("/api/modules")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let modules: Vec<sim_core::ModuleDefinition> = serde_json::from_slice(&body).unwrap();
        assert_eq!(modules.len(), 9);
        assert_eq!(
            modules
                .iter()
                .map(|module| module.labs.len())
                .sum::<usize>(),
            27
        );
    }

    #[tokio::test]
    async fn simulation_endpoint_returns_metrics_and_rejects_unknown_labs() {
        let lab = sim_core::find_lab("m1-l1").unwrap();
        let request_body = serde_json::json!({ "config": lab.reference_config }).to_string();
        let response = api_router()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/simulate/m1-l1")
                    .header("content-type", "application/json")
                    .body(Body::from(request_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let metrics: SimulationMetrics = serde_json::from_slice(&body).unwrap();
        assert!(metrics.sla_passed);

        let response = api_router()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/simulate/not-a-lab")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"config":{}}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn removed_sync_route_is_not_available() {
        let response = api_router()
            .oneshot(
                Request::builder()
                    .uri("/api/sync/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
}
