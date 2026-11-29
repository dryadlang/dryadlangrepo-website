// `/install` serves the same script as `/install.sh`, so
//   curl -fsSL https://<domain>/install | sh
// works on every domain that points at this site.
import { readFileSync } from 'node:fs';

export const GET = () =>
  new Response(readFileSync('public/install.sh'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
