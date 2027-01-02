#!/usr/bin/env python3
"""
Prometheus Telemetry Summary for Gossip Backend Load Tests.
Queries a Prometheus server and prints server-side HTTP, Socket.IO,
handshake, error, CPU, and memory metrics.
"""

import argparse
import json
import math
import urllib.parse
import urllib.request


def query_prom(base_url: str, expr: str) -> list[dict]:
    url = f"{base_url.rstrip('/')}/api/v1/query?" + urllib.parse.urlencode(
        {"query": expr}
    )
    with urllib.request.urlopen(url, timeout=10) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    if data.get("status") != "success":
        raise RuntimeError(f"Prometheus query failed: {data}")
    return data["data"]["result"]


def fmt_val(raw: str, unit: str = "", decimals: int = 2) -> str:
    val = float(raw)
    if math.isnan(val) or math.isinf(val):
        return "N/A"
    return f"{val:.{decimals}f}{unit}"


def print_section(title: str) -> None:
    print(f"\n{'=' * 72}")
    print(f" {title}")
    print(f"{'=' * 72}")


def query_map(base_url: str, expr: str, label: str) -> dict[str, str]:
    return {
        r["metric"].get(label, ""): r["value"][1]
        for r in query_prom(base_url, expr)
    }


def print_http_section(
    base_url: str,
    title: str,
    count_metric: str,
    dur_metric: str,
    job_sel: str,
    w: str,
) -> None:
    print_section(f"{title} (window={w})")
    counts = query_prom(
        base_url,
        f"sum by (route, method, status_code) (increase({count_metric}{{{job_sel}}}[{w}]))",
    )
    rates = query_prom(
        base_url,
        f"sum by (route, method, status_code) (rate({count_metric}{{{job_sel}}}[{w}]))",
    )
    rate_map = {
        (
            r["metric"].get("method", "?"),
            r["metric"].get("route", "?"),
            r["metric"].get("status_code", "?"),
        ): float(r["value"][1])
        for r in rates
    }
    avgs = query_map(
        base_url,
        f"(sum by (route) (rate({dur_metric}_sum{{{job_sel}}}[{w}])) / "
        f"sum by (route) (rate({dur_metric}_count{{{job_sel}}}[{w}]))) * 1000",
        "route",
    )
    p50s = query_map(
        base_url,
        f"histogram_quantile(0.50, sum by (le, route) (rate({dur_metric}_bucket{{{job_sel}}}[{w}]))) * 1000",
        "route",
    )
    p90s = query_map(
        base_url,
        f"histogram_quantile(0.90, sum by (le, route) (rate({dur_metric}_bucket{{{job_sel}}}[{w}]))) * 1000",
        "route",
    )
    p95s = query_map(
        base_url,
        f"histogram_quantile(0.95, sum by (le, route) (rate({dur_metric}_bucket{{{job_sel}}}[{w}]))) * 1000",
        "route",
    )
    p99s = query_map(
        base_url,
        f"histogram_quantile(0.99, sum by (le, route) (rate({dur_metric}_bucket{{{job_sel}}}[{w}]))) * 1000",
        "route",
    )

    if not counts:
        print("  (no traffic in window)")
        return

    print(
        f"  {'METHOD':<7} {'ROUTE':<30} {'STATUS':<7} {'COUNT':>7} {'REQ/S':>8} {'AVG':>10} {'P50':>10} {'P90':>10} {'P95':>10} {'P99':>10}"
    )
    print(f"  {'-' * 116}")
    total_cnt = 0.0
    total_rps = 0.0
    for item in sorted(counts, key=lambda x: float(x["value"][1]), reverse=True):
        m = item["metric"]
        method = m.get("method", "?")
        route = m.get("route", "?")
        status = m.get("status_code", "?")
        cnt = float(item["value"][1])
        if cnt < 0.5:
            continue
        rps = rate_map.get((method, route, status), 0.0)
        total_cnt += cnt
        total_rps += rps
        print(
            f"  {method:<7} {route:<30} {status:<7} "
            f"{cnt:>7.0f} {rps:>7.2f}/s "
            f"{fmt_val(avgs.get(route, 'nan'), 'ms'):>10} "
            f"{fmt_val(p50s.get(route, 'nan'), 'ms'):>10} "
            f"{fmt_val(p90s.get(route, 'nan'), 'ms'):>10} "
            f"{fmt_val(p95s.get(route, 'nan'), 'ms'):>10} "
            f"{fmt_val(p99s.get(route, 'nan'), 'ms'):>10}"
        )
    print(f"  {'-' * 116}")
    print(f"  {'TOTAL':<46} {total_cnt:>7.0f} {total_rps:>7.2f}/s")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Summarize Gossip server-side Prometheus metrics"
    )
    parser.add_argument(
        "--url", default="http://localhost:9090", help="Prometheus base URL"
    )
    parser.add_argument(
        "--window", default="5m", help="Lookback range window (e.g. 2m, 5m, 15m)"
    )
    parser.add_argument(
        "--job", default="gossip-backend", help="Prometheus job label"
    )
    args = parser.parse_args()

    w = args.window
    job_sel = f'job="{args.job}"'

    # 1. Process Health & Errors
    print_section(f"PROCESS HEALTH & ERRORS (job={args.job}, window={w})")
    health_queries = [
        ("RSS Memory", f'process_resident_memory_bytes{{{job_sel}}} / 1024 / 1024', " MB"),
        ("CPU Usage", f'rate(process_cpu_seconds_total{{{job_sel}}}[1m]) * 100', "%"),
        ("Active Sockets", f'socket_active_connections{{{job_sel}}}', ""),
        ("Active Socket Events", f'socket_active_events{{{job_sel}}}', ""),
    ]
    for label, expr, unit in health_queries:
        res = query_prom(args.url, expr)
        val = fmt_val(res[0]["value"][1], unit) if res else "N/A"
        print(f"  {label:<24}: {val}")

    err_res = query_prom(
        args.url,
        f'sum by (source, severity) (increase(app_errors_total{{{job_sel}}}[{w}]))',
    )
    if not err_res:
        print(f"  {'App Errors':<24}: 0")
    else:
        for item in err_res:
            m = item["metric"]
            print(
                f"  App Error [{m.get('source')}/{m.get('severity')}]: "
                f"{fmt_val(item['value'][1], '', 0)}"
            )

    # 2. Normal HTTP Routes
    print_http_section(
        args.url,
        "NORMAL HTTP ROUTES",
        "http_requests_total",
        "http_request_duration_seconds",
        job_sel,
        w,
    )

    # 3. AI HTTP Routes (/api/ai/*)
    print_http_section(
        args.url,
        "AI HTTP ROUTES (/api/ai/*)",
        "ai_requests_total",
        "ai_request_duration_seconds",
        job_sel,
        w,
    )

    # 3. Socket Handshake & Setup Latency
    print_section(f"SOCKET HANDSHAKE & SETUP LATENCY (window={w})")
    hs_queries = [
        ("Attempts", f'increase(socket_connections_total{{{job_sel}}}[{w}])', "", 0),
        ("Connected", f'increase(socket_connected_total{{{job_sel}}}[{w}])', "", 0),
        ("Setup Count", f'increase(socket_handshake_duration_seconds_count{{{job_sel}}}[{w}])', "", 0),
        ("P50 Latency", f'histogram_quantile(0.50, sum by (le) (rate(socket_handshake_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000', " ms", 2),
        ("P90 Latency", f'histogram_quantile(0.90, sum by (le) (rate(socket_handshake_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000', " ms", 2),
        ("P95 Latency", f'histogram_quantile(0.95, sum by (le) (rate(socket_handshake_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000', " ms", 2),
        ("P99 Latency", f'histogram_quantile(0.99, sum by (le) (rate(socket_handshake_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000', " ms", 2),
    ]
    for label, expr, unit, dec in hs_queries:
        res = query_prom(args.url, expr)
        val = fmt_val(res[0]["value"][1], unit, dec) if res else "N/A"
        print(f"  {label:<24}: {val}")

    # 5. Socket Events
    print_section(f"SOCKET EVENTS (window={w})")
    ev_counts = query_prom(
        args.url,
        f'sum by (event, status) (increase(socket_events_total{{{job_sel}}}[{w}]))',
    )
    ev_rates = {
        (r["metric"].get("event", "?"), r["metric"].get("status", "?")): float(r["value"][1])
        for r in query_prom(
            args.url,
            f'sum by (event, status) (rate(socket_events_total{{{job_sel}}}[{w}]))',
        )
    }
    ev_p50 = query_map(
        args.url,
        f'histogram_quantile(0.50, sum by (le, event) (rate(socket_event_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        "event",
    )
    ev_p90 = query_map(
        args.url,
        f'histogram_quantile(0.90, sum by (le, event) (rate(socket_event_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        "event",
    )
    ev_p95 = query_map(
        args.url,
        f'histogram_quantile(0.95, sum by (le, event) (rate(socket_event_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        "event",
    )
    ev_p99 = query_map(
        args.url,
        f'histogram_quantile(0.99, sum by (le, event) (rate(socket_event_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        "event",
    )

    if not ev_counts:
        print("  (no Socket.IO events in window)")
    else:
        print(
            f"  {'EVENT':<36} {'STATUS':<9} {'COUNT':>7} {'EV/S':>8} {'P50':>10} {'P90':>10} {'P95':>10} {'P99':>10}"
        )
        print(f"  {'-' * 106}")
        total_ev = 0.0
        total_eps = 0.0
        for item in sorted(
            ev_counts, key=lambda x: float(x["value"][1]), reverse=True
        ):
            m = item["metric"]
            ev = m.get("event", "?")
            status = m.get("status", "?")
            cnt = float(item["value"][1])
            if cnt < 0.5:
                continue
            eps = ev_rates.get((ev, status), 0.0)
            total_ev += cnt
            total_eps += eps
            print(
                f"  {ev:<36} {status:<9} {cnt:>7.0f} {eps:>7.2f}/s "
                f"{fmt_val(ev_p50.get(ev, 'nan'), 'ms'):>10} "
                f"{fmt_val(ev_p90.get(ev, 'nan'), 'ms'):>10} "
                f"{fmt_val(ev_p95.get(ev, 'nan'), 'ms'):>10} "
                f"{fmt_val(ev_p99.get(ev, 'nan'), 'ms'):>10}"
            )
        print(f"  {'-' * 106}")
        print(f"  {'TOTAL':<46} {total_ev:>7.0f} {total_eps:>7.2f}/s")
    print()


if __name__ == "__main__":
    main()
