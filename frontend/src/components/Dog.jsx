// The sniffer dog. Its face and its magnifying glass show the result; the words below it say the same.
const RAYS = Array.from({ length: 12 }, (_, i) => {
  const point = (k) => `${180 + 320 * Math.cos((k * Math.PI) / 12)} ${140 + 320 * Math.sin((k * Math.PI) / 12)}`;
  return `M180 140L${point(i * 2)}L${point(i * 2 + 1)}Z`;
}).join('');

const BROWS = {
  scam: 'M144 88L168 98M216 88L192 98',
  danger: 'M144 96L166 86M216 96L194 86',
  none: 'M146 91H166M194 91H214',
};

export default function Dog({ mood }) {
  const loud = mood === 'scam' || mood === 'danger';
  return (
    <svg className="dog" viewBox="0 0 360 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <rect className="sky" width="360" height="220" />
      <path className="rays" d={RAYS} />
      <g stroke="#111" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
        <path d="M106 226C108 190 140 172 180 172C220 172 252 190 254 226Z" fill="#f7b955" />
        <path d="M150 186C160 204 200 204 210 186L206 178H154Z" fill="#ff8fc7" />
        <g className="head">
          <g className="ears" fill="#9a5a2c">
            <path d="M134 82C98 74 82 108 90 144C94 164 116 162 122 144L134 106Z" />
            <path d="M226 82C262 74 278 108 270 144C266 164 244 162 238 144L226 106Z" />
          </g>
          <rect x="122" y="62" width="116" height="118" rx="54" fill="#f7b955" />
          <path d="M184 84C216 76 232 100 226 124C214 134 192 130 186 116Z" fill="#fffbe8" stroke="none" />
          <ellipse cx="180" cy="150" rx="40" ry="27" fill="#fffbe8" />
          <circle cx="158" cy="111" r="10" fill="#fff" />
          <circle cx="204" cy="111" r="10" fill="#fff" />
          <circle cx={loud ? 158 : 161} cy="112" r="4.5" fill="#111" stroke="none" />
          <circle cx={loud ? 204 : 207} cy="112" r="4.5" fill="#111" stroke="none" />
          {BROWS[mood] && <path d={BROWS[mood]} fill="none" />}
          <path d="M136 72C138 26 222 26 224 72Z" fill="#c9b4ff" />
          <path d="M104 78C146 60 214 60 256 78C258 90 102 90 104 78Z" fill="#c9b4ff" />
          <g className="nose">
            <ellipse cx="180" cy="135" rx="18" ry="12" fill="#111" />
            <ellipse cx="174" cy="131" rx="5" ry="3" fill="#fff" stroke="none" />
          </g>
          {loud
            ? <path d="M166 156C168 176 192 176 194 156Z" fill="#ff5a4a" />
            : <path d="M180 147V155M162 156C166 167 180 166 180 155C180 166 194 167 198 156" fill="none" />}
        </g>
        <g className="lens">
          <path d="M262 176L236 206" strokeWidth="13" />
          <circle cx="282" cy="150" r="32" fill="#eafcff" strokeWidth="6" />
          <text x="282" y="166" textAnchor="middle" stroke="none" fill="#111">{mood === 'busy' ? '…' : loud ? '!' : '?'}</text>
          <circle cx="238" cy="204" r="16" fill="#f7b955" />
        </g>
        {mood === 'busy' && <path className="sniff" d="M66 122C74 114 58 106 66 98M46 128C56 118 36 108 46 98" fill="none" />}
      </g>
    </svg>
  );
}
