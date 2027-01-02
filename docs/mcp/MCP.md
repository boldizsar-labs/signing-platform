# Signature checking for AI models (MCP server)

`sign-mcp` is a small local program that lets an AI model check electronic signatures. It speaks the
[Model Context Protocol](https://modelcontextprotocol.io) (MCP), so it works with clients that can start a local MCP
server. It sends the files to sign-service and turns the validation result into a short, structured answer.

It only checks. It cannot sign, extend or change a document. Sealing documents issued by AI agents is a separate
topic, and only a [possible direction](../../README.md#limitations-and-next-steps).

The source is in the private sign-service repository.

## What it is for

A validation report is hard to read. The full DSS report of one signature is long XML, and even the service's JSON
summary assumes that the reader knows the terms. With this tool the user can ask in plain words:

- "Is this contract validly signed, and by whom?"
- "Which files in this folder have a signature problem?"
- "Which signatures can no longer be verified after next year?"

The model picks the tool, reads the answer and explains it. The verdict itself always comes from the service.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../images/diagrams/mcp-server-dark.svg">
  <img src="../../images/diagrams/mcp-server-light.svg" alt="The user asks the MCP client. The model passes a path to sign-mcp on the user's computer, which reads the file from an allowed folder and sends it to sign-service with an API key that has no signing keys. Only a short report returns to the model.">
</picture>

The model passes a path, not a document. The program reads the file and sends it to sign-service, and the model gets
only the report. The content of the document never goes through the model.

## Tools

| Tool | Purpose |
|---|---|
| `validate_document` | One file: verdict, signers, times, timestamps, until when it can be verified, errors and warnings. Optionally as of a past time |
| `scan_folder` | Every signed file type in a folder: counts, and details only of the files with a problem |

Supported files: PDF, ASiC-E, ASiC-S and CAdES (`.p7m`, `.p7s`). A detached `contract.pdf.p7s` is checked against
`contract.pdf` next to it.

Verdicts:

| Verdict | Meaning |
|---|---|
| `VALID` | The signature passed |
| `INVALID` | It failed, for example because the content was changed |
| `UNDETERMINED` | The service cannot decide, for example because the issuer is not trusted. `subIndication` says why |
| `NOT_SIGNED` | The file has no signature |
| `NOT_CHECKED` | The file could not be processed (only in a folder scan) |

A valid file can still have an issue: `NO_TIMESTAMP`, `CHANGED_AFTER_SIGNING` or `EXPIRES_SOON`.

## Examples

These are real answers for demo files, sealed with the public test seal of e-Szignó. Paths and some fields are
shortened.

### One document

`validate_document` with `{"path": "contract.pdf"}`:

```json
{
  "file": "C:\\Demo\\contract.pdf",
  "verdict": "VALID",
  "validatedAsOf": "2026-12-28T15:00:18Z",
  "signatureCount": 1,
  "signatures": [{
    "verdict": "VALID",
    "format": "PAdES_BASELINE_LTA",
    "qualification": "N/A",
    "signerName": "EC Minősített-Seal-Tesztelő Péterke",
    "certificateNotAfter": "2029-09-13T07:55:18Z",
    "claimedSigningTime": "2026-12-28T15:00:07Z",
    "provenToExistBy": "2026-12-28T15:00:11Z",
    "timestamps": [
      {"type": "SIGNATURE_TIMESTAMP", "time": "2026-12-28T15:00:11Z", "indication": "PASSED"},
      {"type": "DOCUMENT_TIMESTAMP", "time": "2026-12-28T15:00:12Z", "indication": "PASSED"}
    ],
    "verifiableUntil": "2037-11-13T08:14:59Z",
    "verifiableUntilReason": "archive-timestamp",
    "modificationsDetected": false,
    "errors": ["Unable to build a certificate chain up to a trusted list!"]
  }]
}
```

The test CA is trusted by the service's configuration but is not on the EU trusted list. That is why the signature is
valid while its qualification is `N/A` and the error is there. The report passes both on.

### A folder

`scan_folder` with `{"path": ".", "expiresWithinDays": 3650, "listUnsigned": true}`. The folder has four files:
`contract.pdf` from above, a copy of it with a changed word, a file sealed without a timestamp, and an unsigned draft:

```json
{
  "filesInFolder": 4,
  "filesChecked": 4,
  "continueAfter": null,
  "verdicts": {"VALID": 2, "INVALID": 1, "NOT_SIGNED": 1},
  "issues": {"NO_TIMESTAMP": 1, "EXPIRES_SOON": 1},
  "problems": [
    {"file": "contract-altered.pdf", "verdict": "INVALID", "subIndications": ["HASH_FAILURE"]},
    {"file": "order.pdf", "verdict": "VALID", "issues": ["NO_TIMESTAMP", "EXPIRES_SOON"],
     "verifiableUntil": "2029-09-13T07:55:18Z"},
    {"file": "unsigned-draft.pdf", "verdict": "NOT_SIGNED"}
  ]
}
```

`contract.pdf` has no problem, so it is only counted. The names of the valid files come on request.

## Security

A model may follow instructions it finds in a document, so its input is treated as untrusted. The limits are enforced
in code and by the service, not by the instructions given to the model.

- **A key that cannot sign.** The program has its own API key, with no signing key assigned. If it were misused, the
  service would refuse to sign with `403`. The two tools only validate, but the key itself could still be used to
  request timestamps or extensions through the API, so it has to be kept secret like any other.
- **Allowed folders only.** The user lists the folders the program may read. A path is first checked as text, before
  the file system sees it, because just probing `\\host\share` on Windows can send the user's credentials to that
  host. Links and junctions that could lead out of the folder are not followed. This limits the program, not the
  client: it only protects other files if the client has no file access of its own.
- **One answer for "outside" and "does not exist".** Otherwise the model could find out which files exist elsewhere.
- **Text from documents is data.** Signer names and certificate texts can hold anything the signer chose. They are cut
  to a fixed length, and the server's instructions tell the model to treat them as data. This last part is only a
  request to the model, so nothing relies on it.
- **No redirects.** The HTTP client does not follow them, because the API key header would go along.

## Decisions

**Checking only, no signing.** A wrong answer about a signature can be checked again. A wrong seal is a legal
statement by the organisation. Who may ask for a seal, and for what, belongs to the business system that knows the
document and the user.

**A local program, not an endpoint in the service.** The alternative was MCP inside sign-service. The files are on the
user's computer, so the model would have had to pass the PDF itself, which is slow and puts the content into the
conversation. The service did not have to change.

**MCP, not a command line tool.** A command line tool would work only with clients that may run commands, and that
is a much wider permission than two read-only tools.

**A short report instead of the full one.** The answer keeps what a person would ask about, and leaves the DSS reports
to the service's API.

**The verdict is never the model's.** The program maps the service's result to fixed values, and the model is told not
to turn `UNDETERMINED` into valid or invalid.

## Lessons learned

- **Claimed and proven time need separate fields.** The signing time in a signature is only what the signer's
  computer stated. The report has `claimedSigningTime` and `provenToExistBy`, and the tool description explains the
  difference. With a single "signed at" field, a model would report the claim as a fact.
- **Tell the model the allowed folders.** They are part of the server's instructions, so the model does not have to
  guess a path first.
- **A scan has to fit into the client's time limit.** MCP clients often give up on a call after about a minute, and
  one old signature with dead revocation servers can take that long. No new file starts after 25 seconds, a file gets
  at most 30, and `continueAfter` tells the model where to go on.
- **Counts first, details for problems only.** The answer for a folder stays short even with many files, and at most
  about 100 files are listed in one answer.

## Limitations

- It needs a running sign-service.
- It was tried with one MCP client and a small set of sample files.
- The files are sent to the service for validation, so the service has to be a trusted one.

## Technology

.NET 10, the official C# MCP SDK with stdio transport, and the C# client library of sign-service. Settings come from
environment variables: the service address, the API key or its file, the allowed folders and an optional certificate
to trust.
