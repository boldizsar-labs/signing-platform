# sign-service API at a glance

An overview of the REST API, to show how a client works with the service. It is not a full reference: the service
is not public, and the request and response fields below are the main ones, not all of them.

## Basics

- Every endpoint is under `/api/v1` and needs HTTPS.
- Clients authenticate with an `X-Api-Key` header. Each client may use only the keys configured for it.
  The approval endpoints are the exception: they take a one-time `Sign-Token` instead (see
  [Personal signatures](#personal-signatures)).
- Most operations exist in two forms: synchronous (`/api/v1/pades/b-t`), which returns the signed document in the
  response, and asynchronous (`/api/v1/jobs/pades/b-t`), which creates a job. Large files, batches, high volume
  and anything that needs a person's approval go through jobs.
- Levels in the path: `b-b`, `b-t`, `b-lt`, `b-lta`.
- Errors are plain text with a fitting status code, e.g. `400` for a bad request, `403` for a key the client may
  not use, `409` for a result that is not ready yet, `410` for a result file that is no longer available, `413` for a file over the limit.

## Endpoints

| Method and path | Purpose |
|---|---|
| `GET /keys` | Keys the client may use: certificate, whether a person must approve, default appearance, TSA profile |
| `POST /jobs/pades/{level}` | Sign a PDF (body: the PDF) |
| `POST /jobs/pades/{level}/path` | Sign a PDF on shared storage (body: input and output path) |
| `POST /jobs/{family}/{level}` | Sign in another format: `cades`, `xades`, `jades`, `asic-s`, `asic-e` (body or multipart) |
| `POST /jobs/{family}/{level}/digest` | Sign digests only: the document never leaves the client |
| `POST /jobs/{family}/{level}/countersign` | Countersign an existing signature |
| `POST /jobs/{family}/{level}/extend` | Extend existing signatures, e.g. B-T to B-LTA |
| `POST /jobs/pades/timestamp` | Add a document timestamp |
| `POST /jobs/pades/{level}/batch` | Many PDFs in one multipart request, one job each |
| `POST /jobs/pades/{level}/path-batch` | The same with paths on shared storage |
| `GET /jobs/{id}?wait=30` | Job status, with long polling |
| `GET /jobs/{id}/result` | The signed file, with a `Repr-Digest` header and range support |
| `POST /jobs/{id}/approval-token` | A new one-time token, if the link given to the user expired |
| `DELETE /jobs/{id}` | Cancel the job and delete its files (the audit entry stays) |
| `GET /batches/{id}?wait=30`, `DELETE /batches/{id}` | The same for a batch |
| `POST /validate` | Validate a signed document: JSON summary, or the DSS XML reports with `report=detailed,etsi` |

Paths in the table leave out the `/api/v1` prefix.

### Request headers

| Header | Meaning |
|---|---|
| `Idempotency-Key` | Required on job submission. Repeating the same request returns the existing job with `200` instead of creating a new one |
| `Signing-Key` | Which of the client's keys to use; the client's default if absent |
| `On-Behalf-Of` | The end user the client acts for, recorded in the audit log |
| `Expected-Signer` | `sha256:<certificate hash>` or `serialNumber:<id>`: the job fails unless this certificate signs |
| `Signature-Appearance` | Visible signature: a template name, or `none` |
| `Tsa-Profile` | Which timestamp provider to use, for operations without a key (extension, document timestamp) |
| `Clause`, `Clause-Name`, `Clause-Mode` | A certification clause added to the PDF before signing, as an attachment or an annotation (Base64 UTF-8 text) |

## A job from start to end

Submit a PDF for a B-LTA seal:

```http
POST /api/v1/jobs/pades/b-lta HTTP/1.1
Host: sign-host:8197
X-Api-Key: ...
Idempotency-Key: edms-doc-48213-v1
Signing-Key: org-seal
On-Behalf-Of: jsmith
Signature-Appearance: seal-default
Content-Type: application/pdf

<PDF bytes>
```

```http
HTTP/1.1 202 Accepted
Location: /api/v1/jobs/0b8f6c1e-5d7a-4c38-9f0e-2a4d6b1c9e77
Content-Type: application/json

{
  "id": "0b8f6c1e-5d7a-4c38-9f0e-2a4d6b1c9e77",
  "status": "QUEUED",
  "level": "PAdES_BASELINE_LTA",
  "attempts": 0,
  "createdAt": "2026-12-12T09:14:03.512Z",
  "signingKey": "org-seal",
  "onBehalfOf": "jsmith",
  "format": "pades",
  "tsaProfile": "e-szigno-test"
}
```

Wait for it. The call returns as soon as the status changes, or after 30 seconds with the same status:

```http
GET /api/v1/jobs/0b8f6c1e-5d7a-4c38-9f0e-2a4d6b1c9e77?wait=30 HTTP/1.1
```

```json
{
  "id": "0b8f6c1e-5d7a-4c38-9f0e-2a4d6b1c9e77",
  "status": "DONE",
  "level": "PAdES_BASELINE_LTA",
  "attempts": 1,
  "createdAt": "2026-12-12T09:14:03.512Z",
  "finishedAt": "2026-12-12T09:14:04.388Z",
  "resultUrl": "/api/v1/jobs/0b8f6c1e-5d7a-4c38-9f0e-2a4d6b1c9e77/result",
  "outputSha256": "9c1f...e04a",
  "expiresAt": "2029-03-01T00:00:00Z",
  "expiryReason": "archive-timestamp",
  "format": "pades",
  "tsaProfile": "e-szigno-test"
}
```

`expiresAt` tells when the signature stops being verifiable without further extension, and `expiryReason` what
limits it: the signer certificate, a timestamp or an algorithm. Then download the result:

```http
GET /api/v1/jobs/0b8f6c1e-5d7a-4c38-9f0e-2a4d6b1c9e77/result HTTP/1.1
```

```http
HTTP/1.1 200 OK
Content-Type: application/pdf
Repr-Digest: sha-256=:nB...BK:=

<signed PDF bytes>
```

## Job states

```mermaid
stateDiagram-v2
    [*] --> QUEUED: submitted
    [*] --> AWAITING_APPROVAL: key needs a person
    AWAITING_APPROVAL --> QUEUED: signer approved
    AWAITING_APPROVAL --> FAILED: rejected, wrong signer or expired
    QUEUED --> RUNNING: a worker takes it
    RUNNING --> DONE
    RUNNING --> QUEUED: retry (TSA down, lease lost)
    RUNNING --> FAILED: permanent error
    QUEUED --> FAILED: still waiting after 24 h
    DONE --> [*]: deleted after the retention time
    FAILED --> [*]
```

A batch is `OPEN` while any of its jobs is unfinished and `DONE` after that, with the number of jobs per status.

## Callbacks

Instead of polling, a client can configure a callback address and the events it wants: `job.done`,
`job.failed`, `job.awaiting_approval`, `batch.done` (or a pattern such as `job.*`). The address comes from the
service configuration, never from a request.

```http
POST /hooks/sign HTTP/1.1
Host: edms.example
Content-Type: application/json
Sign-Event-Id: 5e0d1a42-...
Sign-Signature: t=1765531044,v1=3a7f...c2

{"type": "job.done", "jobId": "0b8f6c1e-...", "batchId": null, "idempotencyKey": "edms-doc-48213-v1",
 "status": "DONE", "error": null, "createdAt": "...", "finishedAt": "..."}
```

`v1` is the hex HMAC-SHA256 of `t.body` with the client's secret. During a secret rotation a second `v1` is
signed with the previous secret. Delivery is at least once, in order per job or batch, retried with growing
delays; `Sign-Event-Id` lets the receiver drop duplicates.

## Personal signatures

When the key is the user's own (a card or a mobile remote key), the job starts in `AWAITING_APPROVAL` and the
submission response carries a one-time token:

```json
"approval": {
  "phase": "CERTIFICATE",
  "expiresAt": "2026-12-12T09:19:03Z",
  "token": "..."
}
```

The client passes the token to the local signing program, which then uses the approval endpoints with a
`Sign-Token` header:

| Method and path | Purpose |
|---|---|
| `GET /approval` | The session: documents, expected signer, deadline, and once ready, what to sign |
| `POST /approval/certificate` | The chosen certificate chain (Base64 DER, signer first) |
| `POST /approval/signatures` | One signature value per digest, in order |
| `POST /approval/reject` | The user declined, with a reason |

Between the certificate and the signatures the service checks the signer against `Expected-Signer`, prepares the
documents and computes the digests. After the signatures arrive it verifies each value against the certificate,
then the job goes on like any other: timestamp, revocation data, `DONE`.

## Agent requests (in development)

The optional `sign-agent` module lets an AI agent request a seal within configured rules. The
[README](README.md#in-development-seals-requested-by-ai-agents) describes the idea and what is still missing. These
endpoints may change.

| Method and path | Caller | Purpose |
|---|---|---|
| `POST /agent/seal` | Agent (`Authorization: Bearer`) | Request a seal (multipart: the PDF and a JSON request with document type, amount, currency and key) |
| `GET /agent/seal/{id}?wait=30`, `GET /agent/seal/{id}/result` | Agent | Status with long polling, and the sealed PDF |
| `GET /agent/mandates/{hash}` | Agent | The mandate record of its own request |
| `GET /mandates/{hash}` | Client (`X-Api-Key`) | Any mandate record of the client |
| `GET /agent-approvals`, `GET /agent-approvals/{id}/document` | Client | Requests waiting for approval, and the document |
| `POST /agent-approvals/{id}` | Client | The decision: `approve` or `deny`, and who made it |

A request is `ALLOWED`, `AWAITING_APPROVAL` or `DENIED`, with a reason if denied. While it waits, its job is in an
additional state, `HELD`. An `agent.approval_pending` callback can tell the client about a new one.

## Validation

```http
POST /api/v1/validate HTTP/1.1
Content-Type: application/pdf

<signed PDF bytes>
```

```json
{
  "documentName": "contract.pdf",
  "validationTime": "2026-12-12T09:20:11Z",
  "offline": false,
  "signatureCount": 1,
  "indication": "TOTAL_PASSED",
  "signatures": [{
    "indication": "TOTAL_PASSED",
    "format": "PAdES_BASELINE_LTA",
    "qualification": "QESeal",
    "signer": {"name": "Example Ltd. seal", "serialNumber": "...", "notAfter": "..."},
    "bestSignatureTime": "2026-12-12T09:14:04Z",
    "timestamps": [{"type": "SIGNATURE_TIMESTAMP", "qualification": "QTSA"},
                   {"type": "ARCHIVE_TIMESTAMP", "qualification": "QTSA"}],
    "expiresAt": "2029-03-01T00:00:00Z",
    "pdf": {"coversWholeDocument": true, "modificationsDetected": false},
    "errors": [], "warnings": []
  }]
}
```

Options: `at` validates as of an earlier time, `offline=true` uses only the data inside the document (no OCSP,
CRL or certificate downloads). Detached signatures are sent as multipart with the signed files.
