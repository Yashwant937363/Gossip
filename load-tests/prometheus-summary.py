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

    # 2. HTTP Routes
    print_section(f"HTTP ROUTES (window={w})")
    http_counts = query_prom(
        args.url,
        f'sum by (route, method, status_code) (increase(http_requests_total{{{job_sel}}}[{w}]))',
    )
    http_avgs = {
        r["metric"].get("route", ""): r["value"][1]
        for r in query_prom(
            args.url,
            f'(sum by (route) (rate(http_request_duration_seconds_sum{{{job_sel}}}[{w}])) / '
            f'sum by (route) (rate(http_request_duration_seconds_count{{{job_sel}}}[{w}]))) * 1000',
        )
    }
    http_p50 = {
        r["metric"].get("route", ""): r["value"][1]
        for r in query_prom(
            args.url,
            f'histogram_quantile(0.50, sum by (le, route) (rate(http_request_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        )
    }
    http_p95 = {
        r["metric"].get("route", ""): r["value"][1]
        for r in query_prom(
            args.url,
            f'histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        )
    }
    http_p99 = {
        r["metric"].get("route", ""): r["value"][1]
        for r in query_prom(
            args.url,
            f'histogram_quantile(0.99, sum by (le, route) (rate(http_request_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        )
    }

    if not http_counts:
        print("  (no HTTP traffic in window)")
    else:
        print(
            f"  {'METHOD':<7} {'ROUTE':<30} {'STATUS':<7} {'COUNT':>7} {'AVG':>10} {'P50':>10} {'P95':>10} {'P99':>10}"
        )
        print(f"  {'-' * 96}")
        for item in sorted(
            http_counts, key=lambda x: float(x["value"][1]), reverse=True
        ):
            m = item["metric"]
            route = m.get("route", "?")
            cnt = float(item["value"][1])
            if cnt < 0.5:
                continue
            print(
                f"  {m.get('method', '?'):<7} {route:<30} {m.get('status_code', '?'):<7} "
                f"{cnt:>7.0f} "
                f"{fmt_val(http_avgs.get(route, 'nan'), 'ms'):>10} "
                f"{fmt_val(http_p50.get(route, 'nan'), 'ms'):>10} "
                f"{fmt_val(http_p95.get(route, 'nan'), 'ms'):>10} "
                f"{fmt_val(http_p99.get(route, 'nan'), 'ms'):>10}"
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

    # 4. Socket Events
    print_section(f"SOCKET EVENTS (window={w})")
    ev_counts = query_prom(
        args.url,
        f'sum by (event, status) (increase(socket_events_total{{{job_sel}}}[{w}]))',
    )
    ev_p50 = {
        r["metric"].get("event", ""): r["value"][1]
        for r in query_prom(
            args.url,
            f'histogram_quantile(0.50, sum by (le, event) (rate(socket_event_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        )
    }
    ev_p95 = {
        r["metric"].get("event", ""): r["value"][1]
        for r in query_prom(
            args.url,
            f'histogram_quantile(0.95, sum by (le, event) (rate(socket_event_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        )
    }
    ev_p99 = {
        r["metric"].get("event", ""): r["value"][1]
        for r in query_prom(
            args.url,
            f'histogram_quantile(0.99, sum by (le, event) (rate(socket_event_duration_seconds_bucket{{{job_sel}}}[{w}]))) * 1000',
        )
    }

    if not ev_counts:
        print("  (no Socket.IO events in window)")
    else:
        print(
            f"  {'EVENT':<36} {'STATUS':<9} {'COUNT':>7} {'P50':>10} {'P95':>10} {'P99':>10}"
        )
        print(f"  {'-' * 86}")
        for item in sorted(
            ev_counts, key=lambda x: float(x["value"][1]), reverse=True
        ):
            m = item["metric"]
            ev = m.get("event", "?")
            cnt = float(item["value"][1])
            if cnt < 0.5:
                continue
            print(
                f"  {ev:<36} {m.get('status', '?'):<9} {cnt:>7.0f} "
                f"{fmt_val(ev_p50.get(ev, 'nan'), 'ms'):>10} "
                f"{fmt_val(ev_p95.get(ev, 'nan'), 'ms'):>10} "
                f"{fmt_val(ev_p99.get(ev, 'nan'), 'ms'):>10}"
            )
    print()


if __name__ == "__main__":
    main()
