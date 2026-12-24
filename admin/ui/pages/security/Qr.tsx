import qrcode from 'qrcode-generator';

const EDGE = 4; // modules of white around the code, which readers need

/** Drawn as one path: the Content-Security-Policy does not allow data: addresses. */
export function Qr({ text, label }: { text: string; label: string }) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) path += `M${x + EDGE} ${y + EDGE}h1v1h-1z`;
  return (
    <svg className="qr" role="img" aria-label={label} viewBox={`0 0 ${n + 2 * EDGE} ${n + 2 * EDGE}`} shapeRendering="crispEdges">
      <path d={`M0 0h${n + 2 * EDGE}v${n + 2 * EDGE}h-${n + 2 * EDGE}z`} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
