# sign-service architecture

How the service is built inside, and what happens to a request. The [README](../../README.md#architecture) shows where the
service sits in the whole system, and [API.md](API.md) describes the endpoints. The numbers are the default settings.

## Inside the service

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../images/diagrams/internals-dark.svg">
  <img src="../../images/diagrams/internals-light.svg" alt="Inside sign-service: the REST API leads to the approval watcher, the job queue, synchronous signing and validation. The signing core calls the seal keys, the TSA and OCSP or CRL. Jobs and audit entries are in PostgreSQL, documents are in files.">
</picture>

Everything in the blue frame runs in one process. Dashed boxes are outside it.

- **REST API:** checks the API key, and which signing keys the client may use. The Bridge has a one-time token instead
  of an API key, and reaches the service through the web application.
- **Job queue and workers:** four workers by default. They take jobs from PostgreSQL with `FOR UPDATE SKIP LOCKED`.
- **Approval watcher:** follows the personal signatures, and queues a job when its signature value has arrived.
- **Signing core:** the same code signs synchronous requests and jobs, in every format.
- **Callback sender:** tells clients about finished jobs. It has its own retries, so an unreachable client does not
  affect the job.

## The path of a request

The diagram follows a PDF signature. The other formats take the same path, with their own checks.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../images/diagrams/request-flow-dark.svg">
  <img src="../../images/diagrams/request-flow-light.svg" alt="Flowchart of a PDF signing request. After the checks it is signed while the caller waits, or it becomes a job. If a person holds the key, the job waits for approval before it is queued. A temporary error puts the job back into the queue, any other error ends in FAILED. The client is told about the result by callback or long polling.">
</picture>

- A key held by a person works only with jobs. A synchronous request with such a key gets `400`.
- A path-based job also writes the signed PDF to the shared storage before it becomes `DONE`.
- The status change to `DONE` and the audit entry are written in one transaction.
- Before an approved job is finished, the service computes the data to sign again. It must be the same as what the
  person approved.

## What each level adds

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../images/diagrams/signature-levels-dark.svg">
  <img src="../../images/diagrams/signature-levels-light.svg" alt="Signing steps: prepare, sign, timestamp, revocation data, archive timestamp, integrity check. B-B ends after signing, B-T after the timestamp, B-LT after the revocation data and B-LTA after the archive timestamp.">
</picture>

B-B needs only the key. B-T also needs the TSA, B-LT and B-LTA need the TSA and the revocation services. The integrity
check runs at every level, without network access: the original PDF must be an unchanged part of the result, and the new
signature must match the bytes it covers. A file that fails is not returned or delivered.

## When something fails

| What happens | What the service does | What the client sees |
|---|---|---|
| The TSA, OCSP or CRL service is down | After 3 failures in a row it holds the jobs of that TSA profile, and tries one job every 30 seconds. B-B jobs and other profiles go on | The job waits, and the outage does not use up its attempts. A synchronous request gets `503` |
| The outage lasts longer than a day | Ends the job 24 hours after submission | `FAILED` |
| A worker stops | Its lease expires after 5 minutes and the job is queued again. A late result of the old attempt is dropped | A longer wait, one result |
| The instance following an approval stops | Treats the session as lost after about a minute | `FAILED`, the job has to be submitted again |
| Many or large PDFs arrive | PDFs over 32 MB are processed from files, two at a time. Smaller ones share a memory budget | The job waits. A synchronous request gets `503` after 60 seconds |
| The callback address does not answer | Retries for 24 hours, with delays from 10 seconds to an hour | The result can still be queried |

## What is stored, and for how long

| Data | Content | Kept |
|---|---|---|
| Job files | Input and signed output. The database holds only their ids and hashes | 24 hours after the job ends |
| Jobs and batches | State, attempts, key name, TSA profile, idempotency key | 24 hours after the job ends |
| Approval sessions | State of a personal signature, with only the SHA-256 of the token | Usable until the deadline, deleted later |
| Callbacks | Events and their delivery state | 24 hours after delivery or the final failure |
| Audit log | Client, document hashes, certificate, level and times, but no document | Not deleted by the service |
