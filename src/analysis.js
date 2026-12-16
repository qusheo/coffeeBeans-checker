export const defaults = {
    minArea: 300,
    thresholdOffset: 24,
    spotDelta: 12,
    spotPercent: 5,
    chipPercent: 1,
    lightDelta: 24,
    robustFactor: 2.5
};
const median = a => {
    if (!a.length) return 0;
    a.sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)];
};
function neighbors(p, w, h, fn, diagonal = false) {
    const x = p % w,
        y = Math.floor(p / w);
    for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
            if ((!dx && !dy) || (!diagonal && dx && dy)) continue;
            const X = x + dx,
                Y = y + dy;
            if (X >= 0 && X < w && Y >= 0 && Y < h) fn(Y * w + X);
        }
}
export function otsu(gray) {
    const hist = new Uint32Array(256);
    let sum = 0;
    for (const x of gray) {
        hist[x]++;
        sum += x;
    }
    let n = 0,
        s = 0,
        best = -1,
        t = 0;
    for (let i = 0; i < 256; i++) {
        n += hist[i];
        s += i * hist[i];
        if (!n || n === gray.length) continue;
        const v = n * (gray.length - n) * (s / n - (sum - s) / (gray.length - n)) ** 2;
        if (v > best) {
            best = v;
            t = i;
        }
    }
    return t;
}
function components(mask, w, h, diagonal = false) {
    const seen = new Uint8Array(mask.length),
        out = [];
    for (let p = 0; p < mask.length; p++) {
        if (!mask[p] || seen[p]) continue;
        const q = [p];
        seen[p] = 1;
        for (let i = 0; i < q.length; i++)
            neighbors(
                q[i],
                w,
                h,
                j => {
                    if (mask[j] && !seen[j]) {
                        seen[j] = 1;
                        q.push(j);
                    }
                },
                diagonal
            );
        out.push(q);
    }
    return out;
}
function morph(mask, w, h, dilate) {
    const out = new Uint8Array(mask.length);
    for (let p = 0; p < mask.length; p++) {
        let v = mask[p];
        neighbors(p, w, h, j => {
            v = dilate ? Math.max(v, mask[j]) : Math.min(v, mask[j]);
        });
        if (!dilate && (p % w === 0 || p % w === w - 1 || p < w || p >= w * (h - 1))) v = 0;
        out[p] = v;
    }
    return out;
}
function distance(mask, w, h) {
    const d = Float32Array.from(mask, v => (v ? 1e6 : 0));
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            if (!mask[p]) continue;
            d[p] = Math.min(
                d[p],
                x ? d[p - 1] + 1 : 1,
                y ? d[p - w] + 1 : 1,
                x && y ? d[p - w - 1] + 1.414 : 1e6,
                x < w - 1 && y ? d[p - w + 1] + 1.414 : 1e6
            );
        }
    for (let y = h - 1; y >= 0; y--)
        for (let x = w - 1; x >= 0; x--) {
            const p = y * w + x;
            if (!mask[p]) continue;
            d[p] = Math.min(
                d[p],
                x < w - 1 ? d[p + 1] + 1 : 1,
                y < h - 1 ? d[p + w] + 1 : 1,
                x < w - 1 && y < h - 1 ? d[p + w + 1] + 1.414 : 1e6,
                x && y < h - 1 ? d[p + w - 1] + 1.414 : 1e6
            );
        }
    return d;
}
// Маркерное разделение: локальные ядра дистанционной карты и конкурентный рост.
function split(mask, w, h, minArea) {
    const d = distance(mask, w, h),
        core = new Uint8Array(mask.length),
        parts = components(mask, w, h),
        labels = new Int32Array(mask.length),
        out = [];
    for (const part of parts) {
        if (part.length < minArea) continue;
        let max = 0;
        for (const p of part) max = Math.max(max, d[p]);
        for (const p of part) core[p] = d[p] >= max * 0.55 ? 1 : 0;
        const seeds = [];
        const visited = new Set();
        for (const p of part) {
            if (!core[p] || visited.has(p)) continue;
            const q = [p];
            visited.add(p);
            for (let i = 0; i < q.length; i++)
                neighbors(q[i], w, h, j => {
                    if (core[j] && !visited.has(j)) {
                        visited.add(j);
                        q.push(j);
                    }
                });
            if (q.length >= Math.max(4, minArea * 0.025)) seeds.push(q);
        }
        if (seeds.length < 2) {
            out.push(part);
            for (const p of part) core[p] = 0;
            continue;
        }
        const queue = [];
        const groups = seeds.map(() => []);
        seeds.forEach((s, i) =>
            s.forEach(p => {
                labels[p] = i + 1;
                queue.push(p);
                groups[i].push(p);
            })
        );
        for (let i = 0; i < queue.length; i++) {
            const p = queue[i],
                l = labels[p];
            neighbors(p, w, h, j => {
                if (mask[j] && !labels[j]) {
                    labels[j] = l;
                    queue.push(j);
                    groups[l - 1].push(j);
                }
            });
        }
        if (groups.some(g => g.length < Math.max(minArea, part.length * 0.22))) out.push(part);
        else out.push(...groups);
        for (const p of part) {
            core[p] = 0;
            labels[p] = 0;
        }
    }
    return out;
}
function hull(points) {
    const a = points.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const lower = [],
        upper = [];
    for (const p of a) {
        while (lower.length > 1 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
        lower.push(p);
    }
    for (const p of a.reverse()) {
        while (upper.length > 1 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
        upper.push(p);
    }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
}
function inside(x, y, poly) {
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i],
            b = poly[(i + 1) % poly.length];
        if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false;
    }
    return poly.length >= 3;
}
function lab(r, g, b) {
    const f = v => {
        v /= 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    r = f(r);
    g = f(g);
    b = f(b);
    const t = v => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
    const x = t((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047),
        y = t(0.2126 * r + 0.7152 * g + 0.0722 * b),
        z = t((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
// Цветовые аномалии любого оттенка. Яркость учитывается отдельно,
// чтобы обычные тени и центральная борозда не считались пятнами автоматически.
export function detectColorSpots(colors, local, w, h, o) {
    const base = [0, 1, 2].map(k => median(colors.map(v => v.c[k])));
    const chroma = colors.map(({ c }) => Math.hypot(c[1] - base[1], c[2] - base[2]));
    const light = colors.map(({ c }) => Math.abs(c[0] - base[0]));
    const robustLimit = (values, floor) => {
        const m = median([...values]);
        const mad = median(values.map(v => Math.abs(v - m)));
        return Math.max(floor, m + o.robustFactor * 1.4826 * mad);
    };
    const cLimit = robustLimit(chroma, o.spotDelta),
        lLimit = robustLimit(light, o.lightDelta);
    const spots = new Uint8Array(local.length);
    colors.forEach(({ q, c }, i) => {
        if (chroma[i] >= cLimit || (light[i] >= lLimit && (c[0] > base[0] || chroma[i] >= cLimit * 0.45))) spots[q] = 1;
    });
    // Пространственная согласованность: одиночные пиксели и тонкие линии отбрасываются.
    return morph(morph(spots, w, h, false), w, h, true);
}
export function analyze(image, options = {}) {
    const o = { ...defaults, ...options },
        { width: w, height: h, data } = image;
    const gray = new Uint8Array(w * h);
    for (let p = 0; p < gray.length; p++) gray[p] = Math.round(0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2]);
    const threshold = Math.max(0, Math.min(254, otsu(gray) + o.thresholdOffset));
    let mask = Uint8Array.from(gray, v => (v <= threshold ? 1 : 0));
    mask = morph(morph(mask, w, h, false), w, h, true);
    mask = morph(morph(mask, w, h, true), w, h, false);
    const parts = split(mask, w, h, o.minArea);
    return parts.map((pixels, i) => {
        let x0 = w,
            y0 = h,
            x1 = 0,
            y1 = 0;
        for (const p of pixels) {
            const x = p % w,
                y = Math.floor(p / w);
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        }
        const bw = x1 - x0 + 1,
            bh = y1 - y0 + 1;
        const local = new Uint8Array(bw * bh);
        for (const p of pixels) local[(Math.floor(p / w) - y0) * bw + (p % w) - x0] = 1;
        const d = distance(local, bw, bh),
            boundary = [],
            edge = [],
            colors = [];
        for (let q = 0; q < local.length; q++) {
            if (!local[q]) continue;
            const x = q % bw,
                y = Math.floor(q / bw),
                p = (y + y0) * w + x + x0;
            if (d[q] <= 1.01) {
                boundary.push([x, y]);
                edge.push(p);
            }
            if (d[q] >= Math.max(2, Math.round(Math.min(bw, bh) * 0.035))) {
                const c = lab(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]);
                colors.push({ q, c, p });
            }
        }
        const spots = detectColorSpots(colors, local, bw, bh, o);
        const spotPixels = components(spots, bw, bh, true)
            .filter(g => g.length >= Math.max(5, pixels.length * 0.002))
            .flat()
            .map(q => (Math.floor(q / bw) + y0) * w + (q % bw) + x0);
        const poly = hull(boundary),
            missing = new Uint8Array(local.length);
        for (let y = 0; y < bh; y++)
            for (let x = 0; x < bw; x++) {
                const q = y * bw + x;
                if (!local[q] && inside(x, y, poly)) missing[q] = 1;
            }
        const exterior = new Uint8Array(local.length);
        const queue = [];
        for (let q = 0; q < local.length; q++) {
            const x = q % bw,
                y = Math.floor(q / bw);
            if (!local[q] && (x === 0 || y === 0 || x === bw - 1 || y === bh - 1)) {
                exterior[q] = 1;
                queue.push(q);
            }
        }
        for (let i = 0; i < queue.length; i++)
            neighbors(queue[i], bw, bh, j => {
                if (!local[j] && !exterior[j]) {
                    exterior[j] = 1;
                    queue.push(j);
                }
            });
        const gaps = components(missing, bw, bh, true).filter(
            g =>
                g.some(q => exterior[q]) &&
                g.length >= Math.max(6, pixels.length * 0.005) &&
                g.some(
                    q =>
                        d[q] === 0 &&
                        (() => {
                            let near = false;
                            neighbors(q, bw, bh, j => {
                                if (local[j]) near = true;
                            });
                            return near;
                        })()
                )
        );
        const largest = gaps.sort((a, b) => b.length - a.length)[0] || [];
        const chipPixels = largest.map(q => (Math.floor(q / bw) + y0) * w + (q % bw) + x0);
        const spotRatio = (100 * spotPixels.length) / pixels.length,
            chipRatio = (100 * largest.length) / (pixels.length + largest.length);
        const spot = spotRatio >= o.spotPercent,
            chip = chipRatio >= o.chipPercent;
        return {
            id: i + 1,
            x: x0,
            y: y0,
            w: bw,
            h: bh,
            area: pixels.length,
            edge,
            spotPixels,
            chipPixels,
            spotRatio,
            chipRatio,
            spot,
            chip,
            suspicious: spot || chip
        };
    });
}
