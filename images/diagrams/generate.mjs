// Writes every diagram as <name>-light.svg and <name>-dark.svg next to this file: node images/diagrams/generate.mjs
import { writeFileSync } from 'node:fs';

const themes = {
  light: { bg: '#ffffff', ink: '#1f2328', mute: '#59636e', line: '#d1d9e0', blue: '#0b4f8a', tint: '#eaf2f9', red: '#c1121f' },
  dark: { bg: '#0d1117', ink: '#f0f6fc', mute: '#9198a1', line: '#3d444d', blue: '#7db8ec', tint: '#15202c', red: '#ff7f86' },
};

// --- shapes; the first line of a label is bold, the others are muted
const text = (x, y, s, cls = '', anchor = 'middle') => `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${s}</text>`;
const label = (cx, cy, lines, cls = '') => lines.map((s, i) =>
  text(cx, cy + 5 + (i - (lines.length - 1) / 2) * 18, s, `${i ? 's' : 't'} ${cls}`)).join('');
const box = (x, y, w, h, lines, cls = 'box', r = 5) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" class="${cls}"/>` + label(x + w / 2, y + h / 2, lines, cls === 'core' ? 'inv' : '');
const pill = (x, y, w, h, lines, cls = 'box') => box(x, y, w, h, lines, cls, h / 2);
const choice = (cx, cy, w, h, lines) =>
  `<path class="box" d="M${cx - w / 2} ${cy}L${cx} ${cy - h / 2}L${cx + w / 2} ${cy}L${cx} ${cy + h / 2}z"/>` + label(cx, cy, lines);
const zone = (x, y, w, h, name) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" class="zone"/>` + text(x + 14, y + 23, name, 't b', 'start');
const arrow = (d, cls = 'w') => `<path d="${d}" class="${cls}" marker-end="url(#${cls})"/>`;
const line = d => `<path d="${d}" class="w"/>`;

const diagrams = {
  system: [1000, 440, 'Browser and Bridge reach the web application through a reverse proxy; the web application and other clients call sign-service',
    zone(10, 10, 190, 300, "User's computer") + box(30, 50, 150, 54, ['Browser']) + box(30, 142, 150, 54, ['Bridge', 'approval API'])
    + box(30, 236, 150, 54, ["User's key", 'card or mobile'], 'ext') + line('M105 196V236')
    + zone(250, 10, 510, 420, 'Server') + box(270, 50, 130, 146, ['Reverse proxy', 'TLS']) + box(460, 50, 130, 60, ['Direct Signer', 'web application'])
    + box(625, 50, 120, 60, ['PostgreSQL', 'users, sessions'], 'ext') + box(460, 190, 285, 70, ['sign-service', 'REST API and workers'], 'core')
    + arrow('M180 77H268') + arrow('M180 169H268') + arrow('M400 80H458') + arrow('M590 80H623')
    + arrow('M525 110V188', 'wb') + text(537, 154, 'HTTPS, API key', 's', 'start')
    + box(10, 350, 190, 60, ['Other clients', 'e.g. document management'], 'ext') + arrow('M200 380H232V240H458', 'wb') + text(345, 231, 'HTTPS, API key', 's')
    + box(270, 350, 150, 60, ['PostgreSQL', 'job queue, audit'], 'ext') + box(440, 350, 140, 60, ['Job files'], 'ext') + box(600, 350, 145, 60, ['Seal keys', 'PKCS#11, PKCS#12'], 'ext')
    + line('M600 260V305M345 305H672') + arrow('M345 305V348') + arrow('M510 305V348') + arrow('M672 305V348')
    + zone(800, 10, 190, 300, 'Trust services') + box(820, 50, 150, 54, ['TSA'], 'ext') + box(820, 142, 150, 54, ['OCSP, CRL'], 'ext') + box(820, 236, 150, 54, ['EU trusted lists'], 'ext')
    + line('M745 225H780') + arrow('M780 225V77H818') + arrow('M780 169H818') + arrow('M780 225V263H818')],

  'personal-signature': [1000, 800, 'Sequence of a personal signature between the user, the web application, sign-service, the Bridge, the key and the trust services', (() => {
    const X = [85, 250, 415, 580, 745, 910];
    const heads = [['User'], ['Direct Signer', 'web application'], ['sign-service'], ['Bridge'], ['Card or KSP'], ['TSA, OCSP']];
    const steps = [[0, 1, 'upload a document'], [1, 2, 'submit the job'], [2, 1, 'one-time token'], [0, 3, '"Start signing" opens a link with the token'],
      [3, 2, 'get the request'], [3, 4, 'find certificate'], [3, 2, 'certificate chain'], [2, 2, 'check signer, prepare PDF, compute digests'], [2, 3, 'digests to sign'],
      [3, 4, 'sign: PIN or phone'], [3, 2, 'signature values'], [2, 2, 'verify values against the certificate'], [2, 5, 'timestamp, revocation data'], [2, 1, 'DONE'], [1, 0, 'signed files']];
    return X.map((x, i) => `<path d="M${x} 60V792" class="life"/>` + box(x - 74, 8, 148, 52, heads[i], i === 2 ? 'core' : 'box')).join('')
      + steps.map(([f, t, s], i) => {
        const y = 98 + i * 48, a = X[f], b = X[t];
        if (f === t) return arrow(`M${a} ${y - 12}H${a + 26}V${y + 10}H${a + 2}`) + text(a + 36, y + 4, s, 'halo', 'start');
        return `<circle cx="${a}" cy="${y}" r="3.5" class="dot"/>` + arrow(`M${a} ${y}H${b + (b > a ? -2 : 2)}`, 'wb') + text((a + b) / 2, y - 8, s, 'halo');
      }).join('');
  })()],

  'job-states': [1000, 380, 'A job waits for approval or is queued, runs, and ends as DONE or FAILED; retries put it back into the queue',
    `<circle cx="40" cy="245" r="8" fill="currentColor"/>` + arrow('M48 245H168') + text(104, 236, 'submitted', 's')
    + arrow('M40 237V75H148') + text(50, 160, 'key needs', 's', 'start') + text(50, 178, 'a person', 's', 'start')
    + pill(150, 50, 220, 50, ['AWAITING_APPROVAL']) + arrow('M260 100V218') + text(272, 150, 'signer', 's', 'start') + text(272, 168, 'approved', 's', 'start')
    + pill(170, 220, 180, 50, ['QUEUED']) + arrow('M350 245H498') + text(424, 266, 'a worker takes it', 's')
    + pill(500, 220, 180, 50, ['RUNNING'], 'core') + arrow('M590 220V180H320V218', 'wr') + text(455, 170, 'retry: TSA down, lease lost', 'r')
    + box(780, 130, 160, 56, ['DONE', 'kept for 24 h'], 'box', 28) + box(780, 262, 160, 56, ['FAILED', 'kept for 24 h'], 'bad', 28)
    + arrow('M680 235H730V158H778') + arrow('M680 255H730V290H778', 'wr') + text(722, 306, 'permanent', 'r', 'end') + text(722, 324, 'error', 'r', 'end')
    + arrow('M260 270V355H860V320', 'wr') + text(460, 346, 'still waiting after 24 h', 'r')
    + arrow('M370 75H975V290H942', 'wr') + text(650, 66, 'rejected, wrong signer or expired', 'r')],

  'mcp-server': [1000, 250, 'The model passes a path to sign-mcp, which reads the file and sends it to sign-service; only a short report returns to the model',
    box(10, 62, 100, 64, ['User']) + box(160, 62, 150, 64, ['MCP client', 'with a model']) + arrow('M110 94H158')
    + zone(440, 10, 230, 230, "User's computer") + box(470, 62, 170, 64, ['sign-mcp', 'read-only'], 'core') + box(470, 168, 170, 54, ['Allowed folders'], 'ext')
    + arrow('M555 126V166') + text(567, 152, 'reads', 's', 'start')
    + arrow('M310 82H468', 'wb') + text(375, 72, 'path, question', 's') + arrow('M470 108H312', 'wb') + text(375, 128, 'short report', 's')
    + box(840, 62, 150, 64, ['sign-service', '/validate']) + arrow('M640 82H838', 'wb') + text(755, 72, 'HTTPS: file, API key', 's') + arrow('M840 108H642', 'wb') + text(755, 128, 'validation result', 's')],

  internals: [1000, 620, 'Inside sign-service: the REST API leads to the approval watcher, the job queue, synchronous signing or validation; the signing core calls keys, TSA and OCSP or CRL',
    zone(210, 10, 535, 496, 'sign-service')
    + box(10, 50, 155, 60, ['MCP server', 'validation only'], 'ext') + box(10, 140, 155, 60, ['Bridge', 'one-time token'], 'ext') + box(10, 240, 155, 60, ['Direct Signer', 'web application'], 'ext') + box(10, 340, 155, 60, ['Other clients', 'C# client or REST'], 'ext')
    + box(228, 50, 130, 360, ['REST API', 'API key or', 'token check', '', 'which client', 'may use', 'which key'])
    + box(400, 50, 155, 56, ['Approval watcher']) + box(400, 140, 155, 66, ['Job queue', 'and workers']) + box(400, 236, 155, 60, ['Synchronous', 'signing']) + box(400, 350, 155, 60, ['Validation']) + box(400, 436, 155, 54, ['Callback sender'])
    + box(600, 140, 128, 206, ['Signing core', 'EU DSS', '', 'PAdES, CAdES', 'XAdES, JAdES', 'ASiC-S, ASiC-E'], 'core')
    + box(790, 140, 200, 56, ['Seal keys', 'HSM, Windows, PKCS#12'], 'ext') + box(790, 215, 200, 56, ['TSA', 'one profile per key'], 'ext') + box(790, 290, 200, 56, ['OCSP, CRL', 'cached 60 s and 1 h'], 'ext') + box(790, 365, 200, 56, ['EU trusted lists', 'background refresh'], 'ext')
    + arrow('M165 80H226') + arrow('M88 200V238') + text(98, 224, 'proxied', 's', 'start') + arrow('M165 270H226') + arrow('M165 360H226')
    + arrow('M358 78H398') + arrow('M358 173H398') + arrow('M358 266H398') + arrow('M358 380H398') + arrow('M477 106V138')
    + arrow('M555 173H598', 'wb') + arrow('M555 266H598', 'wb') + arrow('M728 168H788', 'wb') + arrow('M728 243H788', 'wb') + arrow('M728 318H788', 'wb') + arrow('M555 393H788')
    + arrow('M400 463H186V384H167') + text(300, 454, 'signed with HMAC', 's')
    + box(228, 550, 160, 60, ['PostgreSQL', 'jobs, audit'], 'ext') + box(408, 550, 150, 60, ['Job files', 'input and output'], 'ext') + box(578, 550, 167, 60, ['Shared storage', 'path-based requests'], 'ext') + box(790, 550, 200, 60, ['Prometheus', 'metrics on its own port'], 'ext')
    + arrow('M308 506V548') + arrow('M483 506V548') + arrow('M661 506V548') + arrow('M890 550V480H747')],

  'request-flow': [1000, 1790, 'Flowchart of a PDF signing request: checks, then the synchronous or the job path, approval when a person holds the key, signing, retry or failure, and notification',
    pill(330, 10, 280, 52, ['Request arrives', 'HTTPS, X-Api-Key'])
    + arrow('M470 62V98') + choice(470, 144, 290, 92, ['Known API key?']) + arrow('M615 144H698', 'wr') + text(655, 135, 'no', 'r') + pill(700, 120, 250, 48, ['401'], 'bad')
    + arrow('M470 190V226') + text(484, 215, 'yes', 's', 'start') + choice(470, 278, 320, 104, ['Level, key and', 'signer allowed?']) + arrow('M630 278H698', 'wr') + text(662, 269, 'no', 'r') + pill(700, 252, 250, 52, ['400, 403 or 409'], 'bad')
    + arrow('M470 330V366') + text(484, 354, 'yes', 's', 'start') + box(330, 368, 280, 64, ['Upload into a file', 'SHA-256, size, PDF header'])
    + arrow('M470 432V466') + choice(470, 514, 270, 96, ['Which endpoint?']) + arrow('M335 514H272') + text(302, 505, 'sync', 's') + box(20, 482, 250, 64, ['The caller waits', 'small, quick requests'])
    + arrow('M145 546V1202')
    + arrow('M470 562V598') + text(484, 586, 'job', 's', 'start') + choice(470, 650, 320, 104, ['Idempotency-Key', 'seen before?']) + arrow('M630 650H698') + text(662, 641, 'yes', 's') + box(700, 614, 250, 72, ['Same request: that job', 'different request: 409'])
    + arrow('M470 702V738') + text(484, 726, 'no', 's', 'start') + choice(470, 790, 320, 104, ['Does a person', 'hold the key?']) + arrow('M630 790H698') + text(662, 781, 'yes', 's') + box(700, 754, 250, 72, ['AWAITING_APPROVAL', '202 with a one-time token'])
    + arrow('M825 826V856') + box(700, 858, 250, 72, ['Check the certificate', 'expected signer, issuer'])
    + arrow('M825 930V960') + box(700, 962, 250, 60, ['Send the digest', 'signing time is fixed'])
    + arrow('M825 1022V1052') + box(700, 1054, 250, 60, ['The person approves', 'signature value returns'])
    + arrow('M470 842V912') + text(484, 880, 'no', 's', 'start') + box(345, 914, 250, 60, ['Response: 202', 'job id'])
    + arrow('M470 974V1056') + pill(360, 1058, 220, 52, ['QUEUED']) + arrow('M700 1084H582') + arrow('M470 1110V1128') + box(330, 1130, 280, 52, ['RUNNING', 'one worker, 5 minute lease']) + arrow('M470 1182V1202')
    + box(20, 1204, 590, 96, ['Signing core', 'clause, visible signature, digest, signature, timestamp, revocation data', 'ends with an integrity check'], 'core')
    + arrow('M145 1300V1492') + text(159, 1388, 'success', 's', 'start') + text(159, 1406, '(else 4xx, 500 or 503)', 's', 'start') + box(20, 1494, 250, 72, ['Signed PDF in the response', 'and an audit entry'])
    + arrow('M470 1300V1336') + choice(470, 1386, 250, 100, ['Success?']) + arrow('M595 1386H683', 'wr') + text(639, 1377, 'no', 'r') + choice(825, 1386, 280, 110, ['Temporary error,', 'attempts left?'])
    + arrow('M825 1331V1146H640V1102H566', 'wr') + text(837, 1262, 'yes: 10 s, 20 s ...', 'r', 'start')
    + arrow('M825 1441V1502', 'wr') + text(837, 1476, 'no', 'r', 'start') + pill(715, 1504, 220, 52, ['FAILED'], 'bad')
    + `<path d="M950 1084H985" class="wr"/>` + arrow('M950 894H985V1530H937', 'wr') + text(975, 1172, 'rejected, expired', 'r', 'end') + text(975, 1190, 'or wrong signer', 'r', 'end')
    + arrow('M470 1436V1492') + text(484, 1468, 'yes', 's', 'start') + box(345, 1494, 250, 72, ['DONE', 'with the audit entry'])
    + arrow('M470 1566V1610') + arrow('M825 1556V1610') + box(345, 1612, 590, 62, ['The client is told', 'callback, or long polling for up to 60 s'])
    + arrow('M470 1674V1710') + pill(330, 1712, 280, 56, ['Download the result', 'for 24 hours'])],

  'signature-levels': [1000, 325, 'Signing steps, and how far each level from B-B to B-LTA goes', (() => {
    const W = 148, G = 18, x = i => 10 + i * (W + G);
    const steps = [['Prepare', 'clause, visible', 'signature, digest'], ['Sign', 'with the key'], ['Timestamp', 'the TSA gets', 'only a digest'], ['Revocation', 'chain, OCSP', 'and CRL added'], ['Archive', 'timestamp over', 'the whole file'], ['Check', 'before release,', 'no network']];
    const levels = [['B-B', 2, 'who signed what'], ['B-T', 3, 'proves when it existed'], ['B-LT', 4, 'carries the data to verify it later'], ['B-LTA', 5, 'can be renewed with further timestamps']];
    return steps.map((s, i) => box(x(i), 10, W, 86, s, i === 1 ? 'core' : 'box') + (i ? arrow(`M${x(i) - G} 53H${x(i) - 2}`) : '')).join('')
      + levels.map(([n, k, s], i) => `<rect x="10" y="${122 + i * 50}" width="${x(k - 1) + W - 10}" height="38" rx="4" class="bar" opacity="${(0.14 + i * 0.07).toFixed(2)}"/>`
        + text(24, 146 + i * 50, n, 't', 'start') + text(84, 146 + i * 50, s, '', 'start')).join('');
  })()],
};

for (const [theme, c] of Object.entries(themes)) {
  const marker = (id, color) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
  const style = `text{font:14px -apple-system,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif;fill:${c.ink}}.t{font-weight:600}.s{font-size:13px;fill:${c.mute}}`
    + `.r{fill:${c.red};font-size:13px}.b{fill:${c.blue}}.inv{fill:${c.bg}}.halo{font-size:13px;paint-order:stroke;stroke:${c.bg};stroke-width:5px}`
    + `.box{fill:${c.bg};stroke:${c.ink};stroke-width:1.5}.core{fill:${c.blue};stroke:${c.blue}}.ext{fill:${c.bg};stroke:${c.mute};stroke-width:1.5;stroke-dasharray:5 4}`
    + `.bad{fill:${c.bg};stroke:${c.red};stroke-width:2}.zone{fill:${c.tint};stroke:${c.blue};stroke-width:1.5}.bar,.dot{fill:${c.blue}}`
    + `.life{stroke:${c.line};stroke-width:2}.w,.wr,.wb{fill:none;stroke:${c.ink};stroke-width:1.7}.wr{stroke:${c.red};stroke-dasharray:6 4}.wb{stroke:${c.blue};stroke-width:2}`;
  for (const [name, [w, h, title, body]] of Object.entries(diagrams)) {
    writeFileSync(new URL(`${name}-${theme}.svg`, import.meta.url),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" color="${c.ink}" role="img"><title>${title}</title>`
      + `<style>${style}</style><defs>${marker('w', c.ink)}${marker('wr', c.red)}${marker('wb', c.blue)}</defs>\n${body.replace(/></g, '>\n<')}\n</svg>\n`);
  }
}
