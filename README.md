# Signing service and Direct Signer: design and lessons learned

A self-hosted electronic signature platform built on the EU DSS library. It has three parts:

- **sign-service** (Java 21, Spring Boot, EU DSS): a REST service that seals documents with organisation keys
  and coordinates personal qualified signatures. It handles PAdES, XAdES, CAdES, JAdES and ASiC at levels B-B to
  B-LTA, and it validates and extends signatures.
- **[Direct Signer](https://github.com/boldizsar-labs/signing-web)** (ASP.NET Core 9, Razor Pages): a web application where staff upload documents and seal or sign
  them. It is the first client of the service.
- **[Direct Signer Bridge](https://github.com/boldizsar-labs/signing-bridge)** (.NET 9, Windows Forms): a small local program. It signs the service's digests with
  the user's own qualified key. It was tried with a mobile remote key; smart cards use the same Windows interface
  but have not been tried yet.

This is a portfolio project. It runs on a home server with public test certificates from Microsec (e-Szignó), a
Hungarian qualified trust service provider. It is not in production, but it was designed with
production use in mind. The source of the web application and the Bridge is public, the source of sign-service is
private. This repository describes what the system does, why it is built the way it is, and what
was learned on the way.

The architecture, the design and the decisions described here are my own. The code was written with AI
assistance.

## Contents

- [Background](#background)
- [What it does](#what-it-does)
- [In development: seals requested by AI agents](#in-development-seals-requested-by-ai-agents)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [API overview](API.md) (separate page)
- [Key decisions](#key-decisions)
- [Pitfalls worth knowing](#pitfalls-worth-knowing)
- [Measurements](#measurements)
- [Security](#security)
- [Deployment](#deployment)
- [Limitations and next steps](#limitations-and-next-steps)
- [Technology](#technology)

## Background

The system is designed for an organisation with two different signing needs:

1. **Seals at volume.** Its document management system needs to seal 100,000 or more documents a day. Most of
   them come from mass digitisation: scanned and converted documents of every kind, in any format, from
   one-page PDFs to files over a gigabyte. The time to seal one document matters less than throughput and
   reliability. Most documents need long-term validation (B-LT or B-LTA), so every signature calls a timestamp
   authority (TSA) and revocation services (OCSP/CRL).
2. **Personal qualified signatures inside internal tools.** Some documents must be signed by a person, with a
   qualified signature. Staff already have qualified keys: smart cards, or Microsec's mobile remote key (mTKSZ),
   which they approve in a phone app. The goal was to use these existing keys from a web application, without a
   vendor's signing SDK on the server and without a separate desktop signing product.

Third-party solutions exist for both needs: commercial signing SDKs, and the integration SDKs of trust service
providers for their remote signing services. They can be integrated, but they were not the focus of this
project. The aim was a solution built on open standards and an open library, with no vendor SDK in its core. The
EU's own DSS library implements the ETSI standards well, but it is a library, not a service: it has no job queue,
no key management, no API security and no user workflow. This project builds those parts around it.

## What it does

### sign-service

| Area | Capability |
|---|---|
| Formats | PAdES, XAdES, CAdES, JAdES, ASiC-S, ASiC-E |
| Levels | B-B, B-T, B-LT, B-LTA |
| Operations | Sign, parallel signature, countersignature, extension of existing signatures, document timestamp, signing a digest only (the document never leaves the client) |
| Keys | Windows certificate store, PKCS#12 file, PKCS#11 token or HSM. As a plugin: keys on the user's computer (client-side keys) |
| Approval | Keys that need a person's approval: the job waits in `AWAITING_APPROVAL` until the signer approves or the approval expires |
| Validation | Simple JSON result, or the full DSS reports (detailed, diagnostic, ETSI). EU trusted lists are loaded and checked |
| PDF extras | Visible signature from templates, placed on the first free spot of a grid. Certification clause as an attachment or an annotation |
| Jobs | Asynchronous jobs with idempotency keys, long polling, batches, HMAC-signed callbacks. The result shows until when the signature stays verifiable without extension |
| Running it | Per-key TSA profiles, circuit breakers per TSA, Prometheus metrics, audit log, PDFs up to 1.5 GB |

### Direct Signer (web application)

- Upload PDFs and other files, then seal them with an organisation seal or sign them personally.
- PDFs are signed as PAdES. Other files go into ASiC-E containers: one shared container, or one per file.
- Optional visible signature and certification clause.
- Personal signing opens the local Bridge through a `sign-client://` link that carries a one-time token.
- Validation and extension pages for signed documents.
- User management: each user can use only the seals an administrator assigned. Personal signing is tied to the
  certificate recorded for the user.
- Results are kept for 24 hours by default, then deleted, both locally and in the service.
- Hungarian and English UI.

### Direct Signer Bridge (local program)

- Registered as the handler of `sign-client://` links. It accepts only the services listed in its settings.
- Picks the user's certificate from the Windows store. If the request names the expected signer, only that
  certificate qualifies.
- Signs digests through CNG. This works with the Microsec key storage provider, which asks for approval on
  the phone. Smart cards should work the same way, but this has not been tried yet.
- The Bridge never receives the document, only its digest.

## In development: seals requested by AI agents

An organisation may let an AI agent issue documents, such as invoices, in its name. The seal then has to answer two
questions later: who allowed the agent to do this, and within what limits? An optional module of sign-service,
`sign-agent`, is being built for this. The agent never has access to the key; it can only ask for a seal.

```mermaid
flowchart LR
    agent["AI agent"] -- "PDF, request,<br/>access token" --> token["Check token:<br/>agent, principal, scope"]
    token --> rules{"Rules"}
    rules -- "within limit" --> record["Mandate record"]
    rules -- "above limit" --> person["Approval by a person"]
    rules -- "not allowed" --> denied["Denied,<br/>request recorded"]
    person -- approved --> record
    person -- "denied or expired" --> denied
    record --> seal["PAdES seal that refers<br/>to the record"]
```

**Working today**, on the demo installation with a test token issuer and a test seal:

- The agent presents a JWT access token that names both the agent and the person or role it acts for (the `act`
  claim of RFC 8693), and carries what it may request (RFC 9396).
- Rules in the configuration limit the document types, keys, amounts and the number of requests in 24 hours. The
  token can only narrow the rules, never widen them.
- Above the limit the document is held until the client's system sends a person's decision, or the request
  expires.
- Every sealed request has a mandate record: who asked, for whom, under which version of which rule, and who
  approved it. The seal contains the SHA-256 hash of the record, so a later change to the record can be detected.
- Keys can be reserved for agent requests, so these seals can be told apart by their certificate.

**Still to be done:**

- The amount is what the agent states. The service does not yet compare it with the content of the document.
- The approver's own signature on the mandate record. Today the client's system identifies the approver.
- An MCP interface, so that agents can use the service as a tool. Today there is only a REST API.
- A tamper-evident log and an evidence package that can be checked offline.

The seal shows that the document was issued under the organisation's rules with a recorded mandate. It does not
show that the content is correct. The module only gives seals; an agent cannot get a personal signature from it.

## Screenshots

From a demo database, with the Microsec public test seal. The test CA is not on the EU trusted list, so the
validation result notes that the chain does not reach a trusted list.

| | |
|---|---|
| ![Sign form](images/sign-form.png) Upload, seal choice, clause, level and visible signature | ![Progress](images/sign-progress.png) Jobs running in the service |
| ![Result](images/sign-result.png) Two PAdES files and an ASiC-E container | ![Personal signing](images/personal-wait.png) Personal signature waiting for the local program |
| ![History](images/history.png) Sessions of the last 24 hours | ![Validation](images/validate.png) Validation of a B-LTA signature |
| ![Extension](images/extend.png) Extending a signed PDF to B-LTA | ![Seals](images/admin-stamps.png) Seals from the service, named by the administrator |
| ![Users](images/admin-users.png) Users, roles, personal signing | ![User](images/admin-edit-user.png) Seals and expected certificate of a user |

## Architecture

```mermaid
flowchart LR
    subgraph user["User's computer"]
        browser[Browser]
        bridge["Direct Signer Bridge"]
        key[("Smart card or<br/>mobile key (KSP)")]
    end
    subgraph host["Server"]
        proxy["Reverse proxy<br/>(TLS)"]
        web["Direct Signer<br/>web application"]
        webdb[("PostgreSQL")]
        svc["sign-service"]
        svcdb[("PostgreSQL<br/>job queue, audit")]
        files[("Job files")]
        hsm[("Seal keys<br/>PKCS#11 / PKCS#12")]
    end
    subgraph trust["Trust services"]
        tsa["TSA"]
        ocsp["OCSP / CRL"]
        lotl["EU trusted lists"]
    end
    edms["Other clients<br/>(e.g. a document<br/>management system)"]

    browser -- HTTPS --> proxy --> web
    bridge -- "approval API<br/>(via web app)" --> proxy
    bridge --- key
    web --> webdb
    web -- "HTTPS, API key" --> svc
    edms -- "HTTPS, API key" --> svc
    svc --> svcdb
    svc --> files
    svc --- hsm
    svc --> tsa
    svc --> ocsp
    svc --> lotl
```

**sign-service** is one process: REST API and signing workers share a PostgreSQL job queue. Workers take jobs
with `FOR UPDATE SKIP LOCKED`, so several instances can share one database. Documents are stored as files, and
the queue holds only references and hashes. The REST API is summarised in [API.md](API.md).

**Direct Signer** never signs anything itself. It keeps users, sessions and the files of the last 24 hours, and
sends work to the service with its API key. The Bridge reaches the service's approval endpoints through the web
application, so the service does not need to be reachable from users' computers.

### Personal signature with a key on the user's computer

```mermaid
sequenceDiagram
    actor U as User
    participant W as Web application
    participant S as sign-service
    participant B as Bridge
    participant K as Card / KSP
    participant T as TSA, OCSP

    U->>W: Upload, choose personal signature
    W->>S: Submit job (key: client, Expected-Signer, On-Behalf-Of)
    S-->>W: AWAITING_APPROVAL, one-time token
    U->>B: "Start signing" opens sign-client://...&token=...
    B->>S: Get request (documents, expected signer, deadline)
    B->>K: Find matching certificate
    B->>S: Certificate chain
    S->>S: Check signer, prepare PDFs, compute digests
    S-->>B: Digests to sign
    B->>K: Sign digests (PIN on card, or approval on phone)
    B->>S: Signature values
    S->>S: Verify values against the certificate
    S->>T: Timestamp, revocation data
    S-->>W: DONE
    W-->>U: Download signed files
```

The service checks every signature value against the certificate before it builds the final document. A wrong
key, a wrong certificate or a tampered value fails the job; it never produces an invalid PDF.

## Key decisions

Each decision lists the alternative that was considered.

**1. EU DSS as the engine, with a service built around it.** DSS implements the ETSI baseline profiles,
validation and trusted list handling, and it is maintained by the European Commission under LGPL. A commercial
SDK was the alternative. DSS lacks everything around signing (queue, keys, API, security), which is the bulk of
this project.

**2. PostgreSQL as the job queue, not a message broker.** One database already holds the audit log and job
state, and `SKIP LOCKED` with leases gives at-least-once processing across instances. An attempt counter in every
update stops a worker that outlived its lease from overwriting a newer result. RabbitMQ would add a second system
to run, back up and monitor, and the measured throughput did not need it.

**3. Files on disk, references in the queue.** PDFs up to 1.5 GB pass through the service. Keeping them out of
the database keeps the queue small, and files can be moved instead of copied between steps. The cost: several
instances need shared storage (see [Kubernetes](#kubernetes)).

**4. Key types as plugins.** Built-in key sources are the Windows store, PKCS#12 and PKCS#11. Client-side keys
are a plugin loaded through `ServiceLoader`. A key source that needs a vendor SDK, such as a provider's remote
signing service, can be added the same way, without putting the SDK into the core.

**5. Personal signatures with the user's own key, signing only digests.** The service prepares the document and
the local program signs the digest. A trust service provider's integration SDK was the alternative, but it ties
the solution to one provider. The cost is a small program to install on each user's computer. It is designed for
any RSA or EC key in the Windows certificate store, and was tested with the Microsec key storage provider, where
every signature is approved on the phone.

**6. The service does not know users.** It knows clients (API keys) and which keys each client may use. The web
application decides which user may use which seal, and passes the user's name in `On-Behalf-Of` for the audit
log. This keeps the service small and lets every client keep its own user model.

**7. A one-time token per job for the local program.** The Bridge receives a token that is valid for one approval
session, with 5 minutes for each step by default. It never sees the client's API key. A new token can be requested if the link expires.

**8. No silent downgrade.** When a TSA is down, B-T and higher jobs wait (with a circuit breaker per TSA
profile) instead of falling back to B-B. B-B jobs keep running. After 24 hours of waiting a job fails; the
suggested alert rule fires after 15 minutes. A document that silently lacks its timestamp is worse than a late one.

**9. TSA profiles per key.** Each seal names its timestamp provider. One provider going down stops only the
jobs that depend on it.

**10. Results are not kept.** Both the service and the web application delete finished files after 24 hours by
default. Neither is meant to be an archive. Renewing B-LTA timestamps belongs to the system that archives
the documents.

## Pitfalls worth knowing

Problems that cost time, in case they save someone else's.

- **OCSP freshness.** DSS expects revocation data newer than the signature's timestamp. The e-Szignó OCSP
  responder rounds `thisUpdate` to whole seconds, so even without caching a signature could get a "fresh
  revocation data is missing" warning. A short OCSP cache (60 s) with a matching freshness tolerance solved both
  this and the request volume.
- **The DSS HTTP loader opens a new connection for every request.** A pooled loader cut TSA calls from about
  110 ms to about 40 ms. The pool must not retry POSTs on 429 or 503, or an overloaded TSA receives every request
  twice.
- **A missing root certificate serialises signing.** Without the root in the key store, DSS rebuilds the chain
  for every signature inside a `synchronized` method: 17-20 signatures/s instead of 50-90.
- **The DSS default trusted list strategy accepts everything.** It also loads lists with invalid signatures. The
  strict strategy was verified with a forged list of trusted lists (0 keys loaded).
- **Loading all EU trusted lists takes about 2 minutes at startup**, mostly BouncyCastle's primality test on RSA
  moduli. Disabling it would cut this to 34 s but would weaken the whole JVM, so it stays.
- **PDFBox signature placeholders break above 1 GB.** The byte range placeholder is not recognised once the file
  is larger than the placeholder's numbers, and the signature is silently corrupt. The large file path uses a
  larger placeholder.
- **The Java MSCAPI provider has no `NONEwithECDSA`.** EC keys in the Windows store need the message and
  `SHA256withECDSA` instead of a raw digest, which the approval protocol now supports.
- **The Microsec key storage provider asks for approval per signature**, not per batch. Signing three documents
  means three approvals on the phone.

## Measurements

The measurements were made on ordinary hardware, not on servers:

| Machine | CPU | Memory, disk |
|---|---|---|
| Laptop | Intel Core i7-8550U, 4 cores, 8 threads (2017, 15 W mobile CPU) | 16 GB, SATA SSD, Windows 11 |
| Desktop | AMD Ryzen 5 5500, 6 cores, 12 threads | 16 GB, SATA SSD, Debian 13, Docker |
| Home server | Intel Celeron N4120, 4 cores (low-power) | 8 GB, SATA SSD, Debian 13, Docker (demo installation) |

Throughput on the laptop, from the earlier measurements. Full numbers and methods are in the project's
measurement log.

| Scenario | Result |
|---|---|
| PAdES B-B, software key, 8 threads | 68-108 signatures/s, depending on key type |
| PAdES B-T, public test TSA, 1 thread | 4.8/s (about 210 ms each, mostly the TSA) |
| Full service, B-LTA, mock TSA and OCSP, 8 workers | 18.9/s, about 68,000 per hour |
| 600 jobs, 180 s TSA outage, circuit breaker on | All done; 13 TSA requests during the outage instead of hundreds |

In the full service test the mock TSA, the mock OCSP and the 16 sending clients ran in the same JVM as the
service, on the same machine. The service's own share of the CPU was therefore lower than on a dedicated machine.

The same full service test on all three machines (2,000 B-LTA jobs, mock TSA and OCSP with 30 ms latency):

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

Large files, B-LTA, public test TSA, upload and download included:

| File | Laptop | Desktop |
|---|---|---|
| 72 MB PDF | 11-13 s | 6.8-7.5 s |
| 1 GB PDF | 125-180 s | 67 s |
| 1.5 GB PDF | 213-246 s | 105 s |

The desktop is about twice as fast on large files. With two 1.5 GB files signed at once, the CPU was mostly
idle and the SSD moved about 120 MB/s read and 80 MB/s write, so the disk, not the CPU, seems to be the limit
there.

The target of 100,000 signatures a day averages 1.2/s over 24 hours, or about 3.5/s over a working day. The
laptop's load test exceeds this by a wide margin. In production the TSA contract is the limit: B-LTA needs two
timestamps per signature.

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

For small documents on real trust services, the TSA's response time and the contract's request limit decide the
throughput. For large documents the CPU and the disk matter as well.

## Security

- **API keys** are stored as SHA-256 hashes and compared in constant time. Each client may use only the keys
  configured for it.
- **TLS between the parts.** The web application can be given the service's own certificate to trust, so a
  self-signed one works without turning off validation. The service reloads its certificate when the file changes.
- **The approval endpoints** use per-job tokens instead of API keys. The Bridge accepts only the services listed
  in its settings, so a crafted link cannot make it send signatures elsewhere.
- **Expected signer.** The certificate is checked before anything is signed, and every signature value is
  verified before the document is built.
- **Callbacks** are signed with HMAC. Their addresses come from configuration, never from a request, so the
  callback cannot be turned into a request forgery tool.
- **Web application:** antiforgery tokens, a Content Security Policy without inline scripts (set at the reverse
  proxy), and forwarded headers trusted only from the configured proxy network. Error details stay in the log; users see a generic
  message.
- **Audit:** both the service and the web application log who signed what, with document hashes.

## Deployment

### Docker

Both applications ship as Docker images with Compose files. The service image includes SoftHSM for tests. The
demo installation runs on the home server from the measurements (Intel Celeron N4120, 8 GB): the service on its own port with its own TLS
certificate, the web application behind a reverse proxy. The service can also run as a Windows service.

### Kubernetes

The service was not deployed to Kubernetes, but it was designed for more than one instance:

- **One replica works as is:** the Docker image with a persistent volume for the job files and a managed
  PostgreSQL. Configuration goes into a ConfigMap and secrets into a Secret as environment variables.
- **More replicas** need one shared volume for job files (ReadWriteMany, e.g. NFS or a cloud file share). The
  queue, leases, long polling and database migrations already work across instances. Approval sessions do not:
  they live in the instance that opened them, so personal signing needs one replica or routing to that instance.
  Without ReadWriteMany storage, the file layer would move to object storage, which is a contained change.
- **Keys:** PKCS#12 from a Secret, or a network HSM with its client library in the image. The Windows store key
  source does not apply.
- **Probes:** health endpoints are on the management port. A startup probe needs a generous limit, because
  loading the EU trusted lists takes about two minutes.
- **Shutdown:** a large B-LTA signature can take minutes, so the termination grace period should be longer than
  that. A job cut off anyway is picked up again when its lease expires.
- **TLS** ends at the ingress, and the ingress network must be configured as the trusted proxy, so the audit log
  records the real client address.
- **Per-instance limits** (large-file slots, memory budget, circuit breakers, OCSP cache) multiply with the
  number of replicas. The pod memory limit and the JVM heap should be set together.

## Limitations and next steps

- Seals requested by AI agents are [in development](#in-development-seals-requested-by-ai-agents).
- Signing with a real smart card has not been tried.
- Only test certificates have been used. A production setup needs a qualified seal in a QSCD (HSM or remote
  seal) and a TSA contract.
- The OCSP/CRL cache is per instance. A shared cache would reduce revocation requests with many replicas.
- Archive timestamp renewal for B-LTA documents is left to the archiving system.
- Throughput was measured with mock trust services, on a laptop, a desktop and a home server. Only short runs
  used a public test TSA. A run against a TSA under contract, on server hardware, is still to be done.
- The Bridge is Windows only. Smart card signing on macOS or Linux would need another local program.

## Technology

| Part | Stack |
|---|---|
| sign-service | Java 21, Spring Boot 4, EU DSS 6.5, PostgreSQL 18, Flyway, Micrometer/Prometheus, SoftHSM2 for tests |
| Direct Signer | .NET 9, ASP.NET Core Razor Pages, EF Core with Npgsql, ASP.NET Core Identity |
| Bridge | .NET 9, Windows Forms, CNG, single-file executable |
| Clients | C# client library with a sample program |
| Deployment | Docker Compose, Caddy reverse proxy, WinSW for the Windows service |
