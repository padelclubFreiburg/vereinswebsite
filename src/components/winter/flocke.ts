// Schneeflocke als SVG-Pfad (sechs Arme mit je zwei Zweigen), für die winterlichen Motive.
// Gezeichnet wird nur mit Linien, passend zum Linienstil der Spielfeldlinien (CI 6).
export function flockenPfad(cx: number, cy: number, r: number): string {
  const f = (n: number) => n.toFixed(1);
  const teile: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    teile.push(`M${f(cx)} ${f(cy)}L${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}`);
    const bx = cx + 0.6 * r * Math.cos(a);
    const by = cy + 0.6 * r * Math.sin(a);
    for (const seite of [-1, 1]) {
      const b = a + (seite * Math.PI) / 4;
      teile.push(`M${f(bx)} ${f(by)}L${f(bx + 0.32 * r * Math.cos(b))} ${f(by + 0.32 * r * Math.sin(b))}`);
    }
  }
  return teile.join("");
}

// Vierzackiger Funkelstern
export function funkelPfad(x: number, y: number, r: number): string {
  return `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;
}
