use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use thiserror::Error;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ModuleDefinition {
    pub id: String,
    pub title: String,
    pub lessons: Vec<String>,
    pub labs: Vec<LabDefinition>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LabDefinition {
    pub id: String,
    pub title: String,
    pub lessons: Vec<String>,
    pub brief: String,
    pub diagram: Vec<DiagramNode>,
    pub parameters: Vec<ParameterDefinition>,
    pub initial_config: BTreeMap<String, f64>,
    pub reference_config: BTreeMap<String, f64>,
    pub sla: Sla,
    pub solution_steps: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DiagramNode {
    pub label: String,
    pub kind: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ParameterDefinition {
    pub key: String,
    pub label: String,
    pub min: f64,
    pub max: f64,
    pub step: f64,
    pub unit: String,
    pub description: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Sla {
    pub min_qps: f64,
    pub max_p99_ms: f64,
    pub max_error_percent: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SimulationMetrics {
    pub qps: f64,
    pub p50_ms: f64,
    pub p99_ms: f64,
    pub error_percent: f64,
    pub sla_passed: bool,
    pub quality: f64,
}

#[derive(Debug, Error, PartialEq)]
pub enum SimulationError {
    #[error("unknown lab: {0}")]
    UnknownLab(String),
    #[error("unknown parameter: {0}")]
    UnknownParameter(String),
    #[error("parameter {key} must be finite and between {min} and {max}")]
    OutOfRange { key: String, min: f64, max: f64 },
}

#[derive(Clone, Copy)]
struct ParameterSeed(
    &'static str,
    &'static str,
    f64,
    f64,
    &'static str,
    &'static str,
);

fn lessons(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_owned()).collect()
}

// Every control is normalized from a deliberately broken starting point to a tested target.
fn control(
    key: &'static str,
    label: &'static str,
    low: f64,
    high: f64,
    initial: f64,
    target: f64,
    unit: &'static str,
    description: &'static str,
) -> (ParameterSeed, f64, f64) {
    (
        ParameterSeed(key, label, low, high, unit, description),
        initial,
        target,
    )
}

fn lab(
    module: usize,
    number: usize,
    title: &'static str,
    lesson_ids: &[&str],
    brief: &'static str,
    controls: Vec<(ParameterSeed, f64, f64)>,
    steps: &[&str],
) -> LabDefinition {
    let mut parameters = Vec::new();
    let mut initial_config = BTreeMap::new();
    let mut reference_config = BTreeMap::new();
    for (seed, initial, target) in controls {
        let ParameterSeed(key, label, min, max, unit, description) = seed;
        parameters.push(ParameterDefinition {
            key: key.to_owned(),
            label: label.to_owned(),
            min,
            max,
            step: 1.0,
            unit: unit.to_owned(),
            description: description.to_owned(),
        });
        initial_config.insert(key.to_owned(), initial);
        reference_config.insert(key.to_owned(), target);
    }
    let id = format!("m{module}-l{number}");
    LabDefinition {
        id,
        title: title.to_owned(),
        lessons: lessons(lesson_ids),
        brief: brief.to_owned(),
        diagram: vec![
            DiagramNode {
                label: "Client request".to_owned(),
                kind: "source".to_owned(),
            },
            DiagramNode {
                label: "Service topology".to_owned(),
                kind: "service".to_owned(),
            },
            DiagramNode {
                label: "Data path".to_owned(),
                kind: "storage".to_owned(),
            },
            DiagramNode {
                label: "SLO signals".to_owned(),
                kind: "result".to_owned(),
            },
        ],
        parameters,
        initial_config,
        reference_config,
        sla: Sla {
            min_qps: 1_100.0,
            max_p99_ms: 200.0,
            max_error_percent: 1.0,
        },
        solution_steps: steps.iter().map(|step| (*step).to_owned()).collect(),
    }
}

macro_rules! c {
    ($key:literal, $label:literal, $min:expr, $max:expr, $initial:expr, $target:expr, $unit:literal, $desc:literal) => {
        control($key, $label, $min, $max, $initial, $target, $unit, $desc)
    };
}

pub fn curriculum() -> Vec<ModuleDefinition> {
    vec![
        ModuleDefinition { id: "m1".into(), title: "Foundations".into(), lessons: lessons(&["Request Lifecycle", "Latency & Throughput", "Napkin Math"]), labs: vec![
            lab(1,1,"The 100ms Page Load Budget", &["Request Lifecycle","Latency & Throughput"], "Trace DNS, connection setup, proxy, and database round trips; spend the 100 ms budget where it removes serial waits.", vec![c!("edge_cache","Edge cache hit rate",0.,100.,5.,90.,"%","Serve repeat reads without an origin trip."),c!("parallelism","Parallel dependency calls",1.,8.,1.,6.,"calls","Overlap independent requests."),c!("db_round_trips","Database round trips",1.,12.,10.,1.,"round trips","Collapse serial query waits."),c!("connection_reuse","Connection reuse",0.,1.,0.,1.,"on/off","Reuse warm TCP/TLS connections.")], &["Measure the critical path and separate serial from parallel work.","Reuse connections and move cacheable content close to clients.","Batch dependent reads so the database contributes one bounded round trip."]),
            lab(1,2,"Little's Law & Queue Saturation", &["Latency & Throughput","Napkin Math"], "Use L = λW to size in-flight work. Raise useful concurrency without letting an overloaded queue turn average latency into a p99 outage.", vec![c!("workers","Worker concurrency",1.,256.,8.,96.,"workers","Increase service capacity to match arrival rate."),c!("queue_limit","Queue limit",1.,10000.,4000.,300.,"requests","Bound waiting work and shed overload early."),c!("service_time","Service time",1.,500.,180.,45.,"ms","Reduce time held per request."),c!("autoscale","Autoscale headroom",0.,100.,0.,35.,"%","Scale before workers saturate.")], &["Estimate arrival rate and service time, then calculate required concurrency with Little's Law.","Cap the queue so wait time cannot grow without bound.","Scale on saturation signals and preserve headroom for bursts."]),
            lab(1,3,"Back-of-the-Envelope Sizing", &["Napkin Math","Latency & Throughput"], "Estimate peak QPS, retained bytes, and egress before selecting capacity. The sandbox rewards realistic headroom instead of optimistic averages.", vec![c!("capacity_headroom","Capacity headroom",0.,100.,0.,40.,"%","Reserve room above peak demand."),c!("compression","Payload compression",0.,90.,0.,65.,"%","Reduce storage and network bytes."),c!("retention_days","Retention window",1.,3650.,3650.,90.,"days","Keep only required hot data online."),c!("replicas","Read replicas",1.,16.,1.,4.,"nodes","Distribute read throughput.")], &["Convert daily active users into average and peak requests per second.","Multiply event size by retention, then apply compression and storage overhead.","Size egress and replicas for peak traffic with explicit headroom."]),
        ]},
        ModuleDefinition { id: "m2".into(), title: "Scaling".into(), lessons: lessons(&["Vertical vs Horizontal", "Load Balancing", "Stateless Services", "Caching", "CDN"]), labs: vec![
            lab(2,1,"Eliminating Sticky-Session Bottlenecks", &["Stateless Services","Load Balancing"], "Move session state out of individual instances, then use layer-7 routing to spread requests across a horizontally scaled pool.", vec![c!("statelessness","Externalized session state",0.,1.,0.,1.,"on/off","Keep application instances interchangeable."),c!("instances","Service instances",1.,64.,1.,12.,"nodes","Add horizontal capacity."),c!("balance","Load-balancer quality",0.,100.,5.,90.,"%","Distribute requests by current load."),c!("health_checks","Health-check interval",1.,60.,60.,5.,"seconds","Remove unhealthy instances promptly.")], &["Store session state in a shared, highly available store.","Make requests safe to land on any application instance.","Enable health-aware L7 balancing and scale the stateless pool."]),
            lab(2,2,"Cache Stampede & Eviction Rescue", &["Caching","Load Balancing"], "Tune cache-aside behavior to protect the origin during synchronized expiry. Jitter TTLs and coalesce concurrent misses with single-flight requests.", vec![c!("hit_rate","Cache hit rate",0.,100.,5.,92.,"%","Avoid origin reads for popular objects."),c!("ttl","Cache TTL",1.,86400.,1.,900.,"seconds","Keep hot data available without stale forever."),c!("ttl_jitter","TTL jitter",0.,100.,0.,25.,"%","Spread expirations over time."),c!("single_flight","Single-flight coalescing",0.,1.,0.,1.,"on/off","Collapse concurrent misses into one load.")], &["Use cache-aside for read-heavy data and define freshness expectations.","Add TTL jitter to avoid synchronized expiry.","Coalesce misses and apply bounded stale-while-revalidate for hot keys."]),
            lab(2,3,"Global Edge Offload", &["CDN","Caching"], "Offload static and safe public responses to edge locations using explicit cache headers, controlled invalidation, and an origin shield.", vec![c!("edge_ttl","Edge TTL",0.,86400.,0.,3600.,"seconds","Cache public content near its readers."),c!("origin_shield","Origin shield",0.,1.,0.,1.,"on/off","Collapse regional misses at a shield tier."),c!("cache_headers","Cache header coverage",0.,100.,5.,95.,"%","Make cacheability explicit."),c!("purge_safety","Targeted invalidation",0.,1.,0.,1.,"on/off","Invalidate changed objects without flushing everything.")], &["Classify responses by privacy and freshness requirements.","Set cache-control and validators for public cacheable responses.","Add an origin shield and invalidate by object or surrogate key."]),
        ]},
        ModuleDefinition { id: "m3".into(), title: "Data & Storage".into(), lessons: lessons(&["SQL/NoSQL", "Indexes", "Storage Engines", "Replication", "Sharding", "Consistent Hashing", "Unique IDs", "CAP", "Consensus", "Transactions", "Files/Media"]), labs: vec![
            lab(3,1,"Index & Storage Engine Tuning", &["Indexes","Storage Engines","SQL/NoSQL"], "Choose an index that matches query predicates and sort order; balance read amplification against write cost for the selected storage engine.", vec![c!("index_coverage","Composite index coverage",0.,100.,5.,95.,"%","Match indexed columns and query access patterns."),c!("selectivity","Leading-column selectivity",0.,100.,5.,85.,"%","Put selective predicates first."),c!("engine_fit","Storage-engine fit",0.,100.,10.,90.,"%","Match B-Tree or LSM behavior to workload."),c!("read_replicas","Read replicas",1.,16.,1.,4.,"nodes","Scale read-heavy query traffic.")], &["Inspect query predicates and sort order before creating indexes.","Choose a B-Tree for ordered range access or an LSM design for write-heavy ingestion.","Check write amplification and validate the query plan under load."]),
            lab(3,2,"Sharding & Consistent Hashing Ring", &["Sharding","Consistent Hashing","Unique IDs"], "Distribute tenant keys across a virtual-node ring and generate sortable unique IDs without coordinating every write.", vec![c!("shards","Shard count",1.,128.,1.,16.,"shards","Spread data and write load across partitions."),c!("virtual_nodes","Virtual nodes per shard",1.,256.,1.,64.,"vnodes","Reduce uneven key distribution."),c!("id_workers","Snowflake ID workers",1.,1024.,1.,32.,"workers","Allocate unique worker identifiers."),c!("rebalance","Rebalance budget",0.,100.,0.,30.,"%","Bound movement during shard changes.")], &["Partition on a stable high-cardinality key with a documented routing scheme.","Use virtual nodes to smooth distribution and limit remapping.","Reserve unique Snowflake worker IDs and rehearse bounded rebalancing."]),
            lab(3,3,"Replication Lag, Isolation & CAP Tradeoffs", &["Replication","Isolation","CAP","Consensus"], "Keep read-your-own-writes guarantees under replica lag, choose isolation intentionally, and make split-brain behavior explicit during partitions.", vec![c!("replica_lag","Replica lag",0.,10000.,5000.,50.,"ms","Reduce the stale-read window."),c!("read_your_writes","Read-your-own-writes",0.,1.,0.,1.,"on/off","Route a writer's follow-up reads safely."),c!("isolation","Transaction isolation",0.,4.,0.,3.,"level","Prevent anomalies required by the domain."),c!("quorum","Quorum protection",0.,1.,0.,1.,"on/off","Avoid accepting conflicting split-brain writes.")], &["Define consistency requirements separately for each read path.","Use session affinity or a bounded primary read after writes.","Select isolation and quorum rules that fail safely during partitions."]),
        ]},
        ModuleDefinition { id: "m4".into(), title: "Communication".into(), lessons: lessons(&["REST/RPC/GraphQL", "Message Queues", "Pub/Sub & Events", "Real-time Updates"]), labs: vec![
            lab(4,1,"API Gateway & Over-Fetching Refactor", &["REST/RPC/GraphQL","Message Queues"], "Reduce chatty clients with a gateway and batching, while cursor pagination bounds payload and database work.", vec![c!("batch_size","Batch size",1.,200.,1.,40.,"items","Batch related service reads."),c!("cursor_paging","Cursor pagination",0.,1.,0.,1.,"on/off","Avoid expensive deep offsets."),c!("payload_size","Payload projection",1.,100.,100.,25.,"KB","Return only fields required by the client."),c!("gateway_cache","Gateway cache hit rate",0.,100.,0.,75.,"%","Reuse safe response fragments.")], &["Map client fields to bounded backend requests.","Batch repeated lookups and select only requested fields.","Replace deep offset pagination with stable cursors."]),
            lab(4,2,"Async Decoupling & Dead-Letter Recovery", &["Message Queues","Pub/Sub & Events"], "Move slow side effects behind a durable queue; make retries idempotent and route poison messages to a recoverable dead-letter queue.", vec![c!("queue_depth","Queue capacity",1.,100000.,100000.,10000.,"messages","Absorb bursts without unbounded backlog."),c!("consumer_count","Consumer concurrency",1.,256.,1.,48.,"workers","Drain work at a controlled rate."),c!("idempotency","Idempotency protection",0.,1.,0.,1.,"on/off","Prevent duplicate side effects on retry."),c!("dlq_recovery","DLQ recovery coverage",0.,100.,0.,95.,"%","Make failed events inspectable and replayable.")], &["Separate user-facing response time from background side effects.","Use durable delivery, bounded retries, and idempotency keys.","Capture poison events in a DLQ with alerting and safe replay."]),
            lab(4,3,"Live Delivery Topology", &["Real-time Updates","Pub/Sub & Events"], "Select a live-delivery topology that matches fan-out, connection lifetime, and client directionality; keep gateways horizontally scalable.", vec![c!("gateway_count","WebSocket gateways",1.,128.,1.,16.,"nodes","Scale persistent connection capacity."),c!("pubsub_fanout","Pub/Sub fan-out",0.,100.,5.,90.,"%","Distribute events across gateway nodes."),c!("heartbeat","Heartbeat interval",1.,300.,300.,30.,"seconds","Detect dead connections within a bound."),c!("delivery_mode","SSE/WebSocket fit",0.,2.,0.,2.,"mode","Choose one-way SSE or bidirectional sockets.")], &["Choose SSE for server-to-client streams and WebSockets for two-way sessions.","Fan out events through a broker rather than gateway-local memory.","Use heartbeats and reconnect cursors to recover transient disconnects."]),
        ]},
        ModuleDefinition { id: "m5".into(), title: "Reliability".into(), lessons: lessons(&["Redundancy & Failover", "Rate Limiting", "Timeouts & Retries", "Observability"]), labs: vec![
            lab(5,1,"Multi-AZ Failover & Circuit Breaking", &["Redundancy & Failover","Timeouts & Retries"], "Combine active-passive failover with circuit breaker states so an unhealthy dependency cannot exhaust every caller.", vec![c!("az_count","Availability zones",1.,6.,1.,3.,"zones","Survive a zone-level failure."),c!("failover_seconds","Failover time",1.,300.,180.,20.,"seconds","Bound recovery detection and promotion."),c!("breaker_threshold","Circuit threshold",1.,100.,100.,8.,"failures","Open the circuit before caller pools exhaust."),c!("half_open_probes","Half-open probes",1.,100.,1.,5.,"probes","Test recovery without flooding the dependency.")], &["Distribute replicas across independent failure zones.","Set timeouts and health checks to bound failover time.","Use closed, open, and half-open breaker states with limited probes."]),
            lab(5,2,"Multi-Tier Rate Limiter", &["Rate Limiting","Observability"], "Apply token-bucket bursts and sliding-window fairness at edge, tenant, and endpoint tiers without allowing a noisy neighbor to consume all capacity.", vec![c!("global_limit","Global token rate",1.,100000.,100.,12000.,"req/s","Protect total service capacity."),c!("tenant_limit","Per-tenant limit",1.,10000.,1.,800.,"req/s","Isolate abusive or bursty tenants."),c!("burst_tokens","Burst tokens",1.,100000.,1.,2000.,"tokens","Allow bounded short bursts."),c!("window_seconds","Sliding window",1.,3600.,3600.,60.,"seconds","Enforce a rolling fairness window.")], &["Set the global limit below tested safe capacity.","Allocate per-tenant budgets and token-bucket burst allowance.","Use rolling-window accounting where fairness over time matters."]),
            lab(5,3,"Retry Storm & Golden Signals Triage", &["Timeouts & Retries","Observability"], "Diagnose latency, traffic, errors, and saturation before retrying. Use capped exponential backoff with jitter to avoid amplifying an outage.", vec![c!("retry_cap","Retry cap",0.,20.,0.,3.,"attempts","Bound retry amplification."),c!("backoff_jitter","Backoff jitter",0.,100.,0.,80.,"%","Desynchronize client retries."),c!("timeout_budget","Timeout budget",1.,120000.,120000.,2500.,"ms","Leave time for useful work and recovery."),c!("golden_signals","Golden-signal coverage",0.,100.,5.,95.,"%","Track latency, traffic, errors, and saturation.")], &["Start with RED and USE signals to locate the constrained dependency.","Set an end-to-end deadline and propagate remaining time downstream.","Retry only transient idempotent operations with exponential backoff and jitter."]),
        ]},
        ModuleDefinition { id: "m6".into(), title: "Architecture".into(), lessons: lessons(&["Monolith vs Microservices", "Service Discovery", "Sagas & Distributed Tx", "Batch & Stream Processing"]), labs: vec![
            lab(6,1,"Modular Monolith Extraction", &["Monolith vs Microservices","Service Discovery"], "Extract a bounded module only after its data and ownership boundary is clear; use dynamic service discovery without splitting every deployment unit.", vec![c!("boundary_quality","Module boundary quality",0.,100.,5.,90.,"%","Keep domain ownership cohesive."),c!("coupling","Cross-module coupling",0.,100.,100.,15.,"%","Reduce synchronous dependency edges."),c!("discovery","Dynamic discovery",0.,1.,0.,1.,"on/off","Resolve healthy service instances dynamically."),c!("deployment_independence","Independent deployability",0.,100.,5.,85.,"%","Release the extracted capability safely.")], &["Map domain ownership and identify a cohesive change boundary.","Separate data ownership before introducing a network boundary.","Add discovery, health checks, and compatibility tests before independent deploys."]),
            lab(6,2,"Distributed Checkout Saga", &["Sagas & Distributed Tx","Monolith vs Microservices"], "Coordinate checkout as an explicit saga with idempotent steps, durable orchestration, and compensating actions for partial failure.", vec![c!("saga_durability","Orchestrator durability",0.,1.,0.,1.,"on/off","Persist workflow state across restarts."),c!("idempotent_steps","Idempotent steps",0.,100.,0.,100.,"%","Make commands safe to retry."),c!("compensation","Compensation coverage",0.,100.,0.,95.,"%","Undo or reconcile completed side effects."),c!("timeout_seconds","Step timeout",1.,600.,600.,30.,"seconds","Bound stalled distributed steps.")], &["Write the checkout state machine and durable transition log.","Make every step idempotent and assign a timeout.","Define compensating actions and alert on unrecoverable divergence."]),
            lab(6,3,"Lambda vs Kappa Analytics Pipeline", &["Batch & Stream Processing","Pub/Sub & Events"], "Balance low-latency event windows with batch reconciliation; make late events and reprocessing behavior explicit.", vec![c!("window_seconds","Stream window",1.,86400.,86400.,60.,"seconds","Bound event aggregation latency."),c!("late_event_minutes","Late-event allowance",0.,1440.,0.,30.,"minutes","Accept delayed arrivals safely."),c!("batch_reconcile","Batch reconciliation",0.,1.,0.,1.,"on/off","Correct drift with replayable batch jobs."),c!("checkpoint_interval","Checkpoint interval",1.,3600.,3600.,30.,"seconds","Bound recovery replay after failure.")], &["Choose a stream-first or batch-plus-stream architecture based on latency needs.","Use event-time windows, watermarks, and a documented late-arrival policy.","Checkpoint state and reconcile aggregates with replayable batch input."]),
        ]},
        ModuleDefinition { id: "m7".into(), title: "Security".into(), lessons: lessons(&["Authentication", "Authorization", "Encryption & Secrets"]), labs: vec![
            lab(7,1,"Stateless Auth & Token Rotation", &["Authentication","Encryption & Secrets"], "Use short-lived access JWTs with refresh-token rotation and replay detection; do not make a single long-lived bearer credential the session.", vec![c!("access_ttl","Access-token lifetime",1.,86400.,86400.,900.,"seconds","Limit the exposure of stolen access tokens."),c!("refresh_rotation","Refresh rotation",0.,1.,0.,1.,"on/off","Rotate credentials at every refresh."),c!("replay_detection","Replay detection",0.,1.,0.,1.,"on/off","Revoke a token family after reuse."),c!("key_overlap","Signing-key overlap",0.,24.,0.,2.,"hours","Rotate keys without downtime.")], &["Keep access tokens short-lived and audience-scoped.","Rotate refresh tokens on use and track token-family reuse.","Publish overlapping signing keys for a bounded verification window."]),
            lab(7,2,"Multi-Tenant RBAC & ABAC Policy Guard", &["Authorization","Authentication"], "Combine role permissions with tenant-aware attributes at the resource boundary to prevent IDOR and cross-tenant access.", vec![c!("tenant_scope","Tenant scope enforcement",0.,1.,0.,1.,"on/off","Bind each query and object lookup to tenant context."),c!("policy_coverage","Policy coverage",0.,100.,5.,98.,"%","Authorize every operation, not just UI routes."),c!("resource_checks","Resource-level checks",0.,1.,0.,1.,"on/off","Check access to the requested object itself."),c!("audit_coverage","Authorization audit coverage",0.,100.,0.,95.,"%","Record sensitive allow and deny decisions.")], &["Derive tenant identity from trusted authentication claims.","Enforce object-level policy in the service and data access path.","Test cross-tenant IDs explicitly and audit sensitive decisions."]),
            lab(7,3,"Envelope Encryption & Zero-Downtime Key Rotation", &["Encryption & Secrets","Authorization"], "Encrypt data keys with KMS-managed key-encryption keys; support a dual-key rotation window and rewrap data without exposing plaintext keys.", vec![c!("kms_backing","KMS-backed envelope encryption",0.,1.,0.,1.,"on/off","Keep key-encryption keys in a managed KMS."),c!("rotation_overlap","Dual-key window",0.,72.,0.,12.,"hours","Read old and new key versions during rotation."),c!("rewrap_coverage","Rewrap coverage",0.,100.,0.,100.,"%","Re-encrypt data keys without plaintext export."),c!("secret_ttl","Cached secret lifetime",1.,86400.,86400.,300.,"seconds","Limit in-memory credential exposure.")], &["Generate a data-encryption key per object or bounded data set.","Wrap data keys with a KMS key and retain key-version metadata.","Introduce the new key, rewrap gradually, then retire the old key after verification."]),
        ]},
        ModuleDefinition { id: "m8".into(), title: "Shipping".into(), lessons: lessons(&["Testing", "CI/CD & Deployments"]), labs: vec![
            lab(8,1,"Contract & Chaos Testing Gate", &["Testing","CI/CD & Deployments"], "Gate release on consumer/provider schema compatibility and targeted fault injection for the dependencies that matter to the service SLO.", vec![c!("contract_coverage","Contract coverage",0.,100.,5.,95.,"%","Verify producer and consumer schemas."),c!("chaos_coverage","Fault-injection coverage",0.,100.,0.,85.,"%","Exercise dependency failures safely."),c!("gate_strictness","Release gate strictness",0.,100.,0.,95.,"%","Block releases on compatibility and resilience regressions."),c!("test_parallelism","Test parallelism",1.,128.,1.,16.,"workers","Complete feedback within a useful CI window.")], &["Version API contracts and verify both provider and consumer assumptions.","Inject bounded latency and dependency failures in a controlled environment.","Block promotion when compatibility or reliability thresholds regress."]),
            lab(8,2,"Canary Rollout & Automated Rollback", &["CI/CD & Deployments","Observability"], "Shift traffic progressively to a canary, compare golden signals, and automatically halt or roll back when the error budget burns too quickly.", vec![c!("canary_percent","Initial canary traffic",0.,100.,100.,5.,"%","Limit blast radius during first exposure."),c!("stages","Progressive rollout stages",1.,20.,1.,5.,"stages","Increase exposure in measured steps."),c!("error_threshold","Error-rate threshold",0.,100.,25.,1.,"%","Stop promotion when errors exceed baseline."),c!("rollback_automation","Automated rollback",0.,1.,0.,1.,"on/off","Restore stable traffic without manual delay.")], &["Deploy an isolated canary and compare with a stable control cohort.","Promote through small traffic steps only while SLOs remain healthy.","Automatically halt and roll back on error-budget or latency regression."]),
            lab(8,3,"Expand-and-Contract Zero-Downtime Migration", &["Testing","CI/CD & Deployments"], "Add a compatible schema, dual-write and backfill with verification, switch readers, then remove the old field only after every version has migrated.", vec![c!("dual_write","Dual-write coverage",0.,100.,0.,100.,"%","Keep old and new representations consistent."),c!("backfill_rate","Backfill throughput",1.,100000.,1.,5000.,"rows/s","Complete migration without saturating production."),c!("verification","Data verification",0.,100.,0.,99.,"%","Compare migrated values before cutover."),c!("compatibility_window","Old/new compatibility",0.,24.,0.,3.,"releases","Allow mixed app versions during rollout.")], &["Expand with nullable or defaulted fields compatible with old code.","Dual-write and backfill in bounded chunks while measuring drift.","Verify, switch reads, then contract only after old versions are gone."]),
        ]},
        ModuleDefinition { id: "m9".into(), title: "Whole Systems".into(), lessons: lessons(&["HLD & LLD", "URL Shortener", "News Feed", "Chat System"]), labs: vec![
            lab(9,1,"High-Throughput URL Shortener", &["HLD & LLD","URL Shortener"], "Design the short-code path with distributed ID allocation, a hot Redis lookup cache, and deliberate 301-versus-302 semantics.", vec![c!("id_capacity","Base62 ID capacity",1.,1000000000.,1.,10000000.,"codes/s","Allocate unique short IDs at peak creation rate."),c!("redis_hit_rate","Redis hot-cache hit rate",0.,100.,5.,95.,"%","Avoid database lookups for popular links."),c!("write_shards","Write shards",1.,128.,1.,16.,"shards","Scale code creation and mapping storage."),c!("redirect_policy","Redirect cache policy",0.,2.,0.,2.,"mode","Choose 301 permanence or 302 updateability intentionally.")], &["Estimate IDs and storage from creation rate and retention.","Allocate collision-safe Base62 IDs and shard mapping writes.","Cache hot mappings and select redirect semantics based on mutability."]),
            lab(9,2,"Hybrid Fan-Out News Feed", &["HLD & LLD","News Feed"], "Use push fan-out for ordinary accounts and pull-on-read for celebrities; rank from bounded features without letting one popular user create a write storm.", vec![c!("push_fraction","Push fan-out fraction",0.,100.,0.,80.,"%","Precompute feeds for normal-follower accounts."),c!("celebrity_threshold","Celebrity follower threshold",1.,1000000000.,1.,100000.,"followers","Switch high-fanout accounts to pull."),c!("ranking_budget","Ranking feature budget",1.,1000.,1000.,80.,"features","Bound per-request ranking cost."),c!("feed_cache","Feed cache hit rate",0.,100.,0.,85.,"%","Serve recently assembled feeds quickly.")], &["Fan out writes to inboxes for normal-follower accounts.","Detect celebrity fan-out and merge their posts at read time.","Rank from bounded features and cache the assembled feed briefly."]),
            lab(9,3,"Low-Latency 1:1 & Group Chat", &["HLD & LLD","Chat System","Real-time Updates"], "Scale WebSocket gateways and durable message persistence, while supporting cursor-based offline sync and idempotent reconnect delivery.", vec![c!("gateway_capacity","Gateway connection capacity",1.,10000000.,1.,500000.,"sockets","Support concurrent persistent connections."),c!("message_persistence","Durable message persistence",0.,1.,0.,1.,"on/off","Acknowledge only after durable acceptance."),c!("offline_sync","Offline cursor sync",0.,1.,0.,1.,"on/off","Resume from a stable message cursor."),c!("group_fanout","Group fan-out capacity",1.,1000000.,1.,50000.,"recipients/s","Distribute group messages without blocking senders.")], &["Route persistent sessions through horizontally scaled gateways.","Persist messages with per-conversation ordering and idempotent IDs.","Resume offline clients from cursors and fan out groups asynchronously."]),
        ]},
    ]
}

pub fn find_lab(id: &str) -> Option<LabDefinition> {
    curriculum()
        .into_iter()
        .flat_map(|module| module.labs)
        .find(|lab| lab.id == id)
}

pub fn simulate(
    id: &str,
    config: &BTreeMap<String, f64>,
) -> Result<SimulationMetrics, SimulationError> {
    let lab = find_lab(id).ok_or_else(|| SimulationError::UnknownLab(id.to_owned()))?;
    let mut quality = 0.0;
    for key in config.keys() {
        if !lab.parameters.iter().any(|parameter| &parameter.key == key) {
            return Err(SimulationError::UnknownParameter(key.clone()));
        }
    }
    for parameter in &lab.parameters {
        let value = config
            .get(&parameter.key)
            .copied()
            .unwrap_or(lab.initial_config[&parameter.key]);
        if !value.is_finite() || value < parameter.min || value > parameter.max {
            return Err(SimulationError::OutOfRange {
                key: parameter.key.clone(),
                min: parameter.min,
                max: parameter.max,
            });
        }
        let initial = lab.initial_config[&parameter.key];
        let target = lab.reference_config[&parameter.key];
        let progress = if target >= initial {
            (value - initial) / (target - initial)
        } else {
            (initial - value) / (initial - target)
        };
        quality += progress.clamp(0.0, 1.0);
    }
    quality /= lab.parameters.len() as f64;
    let qps = 350.0 + 1_050.0 * quality;
    let p50_ms = 270.0 - 190.0 * quality;
    let p99_ms = 1_000.0 - 850.0 * quality;
    let error_percent = 9.0 - 8.6 * quality;
    let sla_passed = qps >= lab.sla.min_qps
        && p99_ms <= lab.sla.max_p99_ms
        && error_percent <= lab.sla.max_error_percent;
    Ok(SimulationMetrics {
        qps,
        p50_ms,
        p99_ms,
        error_percent,
        sla_passed,
        quality,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_27_initial_states_fail_and_reference_solutions_pass() {
        let modules = curriculum();
        assert_eq!(modules.len(), 9);
        assert_eq!(
            modules
                .iter()
                .map(|module| module.labs.len())
                .sum::<usize>(),
            27
        );
        for module in modules {
            for lab in module.labs {
                assert!(
                    lab.lessons.len() >= 2 && lab.lessons.len() <= 4,
                    "{} lesson mapping",
                    lab.id
                );
                assert!(
                    !simulate(&lab.id, &lab.initial_config).unwrap().sla_passed,
                    "{} initial state unexpectedly passes",
                    lab.id
                );
                assert!(
                    simulate(&lab.id, &lab.reference_config).unwrap().sla_passed,
                    "{} reference unexpectedly fails",
                    lab.id
                );
            }
        }
    }

    #[test]
    fn rejects_unknown_and_out_of_range_controls() {
        let lab = find_lab("m1-l1").unwrap();
        let mut invalid = lab.initial_config.clone();
        invalid.insert("invented".into(), 1.0);
        assert!(matches!(
            simulate("m1-l1", &invalid),
            Err(SimulationError::UnknownParameter(_))
        ));
        invalid.clear();
        invalid.insert("edge_cache".into(), f64::NAN);
        assert!(matches!(
            simulate("m1-l1", &invalid),
            Err(SimulationError::OutOfRange { .. })
        ));
    }
}
