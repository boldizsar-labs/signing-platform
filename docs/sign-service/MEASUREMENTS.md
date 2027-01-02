# Measurements

Throughput and latency of sign-service, the service described in the [README](../../README.md).

## Machines

The measurements were made with DSS 6.5.1 unless noted, on ordinary hardware, not on servers:

| Machine | CPU | Memory, disk |
|---|---|---|
| Laptop | Intel Core i7-8550U, 4 cores, 8 threads (2017, 15 W mobile CPU) | 16 GB, SATA SSD, Windows 11 |
| Desktop | AMD Ryzen 5 5500, 6 cores, 12 threads | 16 GB, SATA SSD, Debian 13, Docker |
| Home server | Intel Celeron N4120, 4 cores (low-power) | 8 GB, SATA SSD, Debian 13, Docker (demo installation) |

## One signature, end to end

How long a caller waits for one signature: upload, signing, timestamp, OCSP and download of the signed PDF. Measured
on 30 December 2026 with DSS 6.5.2, one synchronous request at a time, with [FreeTSA](https://freetsa.org) and the
public test OCSP of e-Szignó. Median, with the fastest and slowest run in brackets:

| PDF | Level | Home server | Laptop | Desktop | TSA share |
|---|---|---|---|---|---|
| 100 KB | B-T | 0.31 s (0.27-2.73) | 0.27 s (0.25-0.40) | 0.25 s (0.22-0.26) | 0.2 s |
| 100 KB | B-LTA | 0.57 s (0.55-2.05) | 0.52 s (0.50-0.53) | 0.51 s (0.50-0.51) | 0.4 s |
| 10 MB | B-T | 0.95 s (0.91-0.97) | 1.02 s (0.86-1.19) | 0.46 s (0.43-0.50) | 0.2 s |
| 10 MB | B-LTA | 2.46 s (2.33-2.49) | 3.06 s (2.71-3.49) | 1.01 s (1.00-1.73) | 0.4 s |
| 100 MB | B-T | 15.6 s (13.2-27.1) | 5.6 s (5.1-9.4) | 2.6 s (2.3-2.9) | 0.2 s |
| 100 MB | B-LTA | 37.3 s (25.3-46.6) | 19.4 s (19.0-19.7) | 7.2 s (6.6-8.0) | 0.4 s |

- For a small PDF the TSA takes most of the time and the machine hardly matters. For a large one it is the opposite.
- After a minute without requests, a 100 KB B-LTA signature takes about 1.6 s: the TSA connection has to be opened
  again, and the cached OCSP response has expired.
- The values come from 10 runs at 100 KB and 5 at the other sizes, after a warm-up. The client ran on the measured
  machine over plain HTTP, so network and TLS time are not included.
- FreeTSA accepts one request per second from an address. A local proxy spaced the requests, and its waiting time was
  subtracted. This is why the run says nothing about throughput.
- Two requests on the home server got `503` and are not in the table. One was an error of the TSA, the cause of the
  other was not investigated.

## First measurements on the laptop

| Scenario | Result |
|---|---|
| PAdES B-B, software key, 8 threads | 68-108 signatures/s, depending on key type |
| PAdES B-T, public test TSA, 1 thread | 4.8/s (about 210 ms each, mostly the TSA) |
| Full service, B-LTA, mock TSA and OCSP, 8 workers | 18.9/s, about 68,000 per hour |
| 600 jobs, 180 s TSA outage, circuit breaker on | All done; 13 TSA requests during the outage instead of hundreds |

In the full service test the mock TSA, the mock OCSP and the 16 sending clients ran in the same JVM as the
service, on the same machine. The service's own share of the CPU was therefore lower than on a dedicated machine.

## Full service on three machines

The same full service test on all three machines (2,000 B-LTA jobs on a blank one-page PDF, mock TSA and OCSP with 30 ms
latency):

| Machine | Workers | Jobs/s | Per hour | Signing p50 |
|---|---|---|---|---|
| Home server (Celeron N4120) | 4 | 14.2 | about 51,000 | 0.21 s |
| Home server (Celeron N4120) | 8 | 19.0 | about 68,000 | 0.32 s |
| Laptop (i7-8550U) | 8 | 18.8 | about 68,000 | 0.30 s |
| Desktop (Ryzen 5 5500) | 8 | 45.4 | about 163,000 | 0.17 s |
| Desktop (Ryzen 5 5500) | 12 | 63.8 | about 230,000 | 0.17 s |

- Throughput follows CPU power. The desktop is 2.4 times faster than the laptop with the same 8 workers, and
  with 12 workers (one per thread) 3.4 times faster. Signing time per job stayed the same, so more cores gave
  more throughput.
- The low-power home server matched the laptop. The laptop's mobile CPU slows down under sustained load, and
  it ran on Windows with other programs open; the server ran Linux with Docker, next to the demo services.
- Even the weakest machine handles 100,000 signatures in one and a half to two hours of work.

## Large files

All at level B-LTA:

| File | Laptop | Desktop |
|---|---|---|
| 72 MB PDF | 11-13 s | 6.8-7.5 s |
| 1 GB PDF | 125-180 s (signing only) | 67 s |
| 1.5 GB PDF | 213-246 s (signing only) | 105 s |

The times are for the full service with the public test TSA, upload and download included, with the client on the
same machine. The two laptop values marked "signing only" are different: they come from a test that calls the signing
code directly, with a local test TSA and no upload or download.

On the 72 MB file, measured the same way on both machines, the desktop is about 1.7 times faster. With two 1.5 GB
files signed at once on the desktop, the CPU was mostly idle and the SSD moved about 120 MB/s read and 80 MB/s write,
so the disk, not the CPU, seems to be the limit there.

## Against the daily target

The target of 100,000 signatures a day averages 1.2/s over 24 hours, or about 3.5/s over a working day. The
laptop's load test exceeds this by a wide margin. In production the TSA contract is the limit: B-LTA needs two
timestamps per signature.

## With a real test TSA

A short run against the real public test TSA, on the home server (4 workers, small PDF, 50 B-T jobs): every job
finished in 70-180 ms from submission, median 90 ms, timestamp included, with no retries. The jobs finished
faster than the test client could submit them, so this run shows latency, not throughput. The test TSA was not
loaded with more requests than that.

Documents from digitisation are larger. The same server with a 10 MB scanned page, against the real test TSA:

| Level | Jobs | Time from job creation to done (min / median / max) |
|---|---|---|
| B-T | 10 | 1.1 / 1.5 / 2.1 s |
| B-LTA | 5 | 4.1 / 4.3 / 5.0 s |

All jobs succeeded on the first attempt. Most of the time goes into processing 10 MB on a low-power CPU, not
into the TSA. At this rate the home server would sign about 80,000 such documents a day at B-LTA; 100,000 or
more needs a stronger machine, such as the desktop above.

## What limits throughput

For small documents on real trust services, the TSA's response time and the contract's request limit decide the
throughput. For large documents the CPU and the disk matter as well.
