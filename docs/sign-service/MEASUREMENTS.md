# Measurements

Throughput and latency of sign-service, the service described in the [README](../../README.md).

## Machines

The measurements were made with DSS 6.5.1, on ordinary hardware, not on servers:

| Machine | CPU | Memory, disk |
|---|---|---|
| Laptop | Intel Core i7-8550U, 4 cores, 8 threads (2017, 15 W mobile CPU) | 16 GB, SATA SSD, Windows 11 |
| Desktop | AMD Ryzen 5 5500, 6 cores, 12 threads | 16 GB, SATA SSD, Debian 13, Docker |
| Home server | Intel Celeron N4120, 4 cores (low-power) | 8 GB, SATA SSD, Debian 13, Docker (demo installation) |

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
