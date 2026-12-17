import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, otsu } from '../src/analysis.js';
function photo() {
    const width = 240,
        height = 110,
        data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            let c = [245, 245, 245];
            for (const cx of [40, 120, 200])
                if (((x - cx) / 25) ** 2 + ((y - 55) / 35) ** 2 <= 1) {
                    c = [145, 100, 65];
                    if (cx === 120 && (x - 129) ** 2 + (y - 50) ** 2 < 100) c = [65, 110, 45];
                    if (cx === 200 && x > 203 && Math.abs(y - 55) < 12) c = [245, 245, 245];
                }
            data.set([...c, 255], (y * width + x) * 4);
        }
    return { width, height, data };
}
test('Otsu separates two brightness levels', () => assert.equal(otsu(Uint8Array.from([20, 20, 220, 220])), 20));
test('clean, green spot and chipped grain', () => {
    const r = analyze(photo());
    assert.equal(r.length, 3);
    r.sort((a, b) => a.x - b.x);
    assert.equal(r[0].suspicious, false);
    assert.equal(r[1].spot, true);
    assert.equal(r[2].chip, true);
});
test('spots in multiple hue directions', () => {
    for (const color of [
        [65, 110, 45],
        [100, 65, 125],
        [205, 155, 40],
        [125, 125, 125]
    ]) {
        const im = photo();
        for (let y = 40; y < 60; y++)
            for (let x = 119; x < 139; x++) if ((x - 129) ** 2 + (y - 50) ** 2 < 100) im.data.set([...color, 255], (y * im.width + x) * 4);
        const g = analyze(im).sort((a, b) => a.x - b.x)[1];
        assert.equal(g.spot, true, JSON.stringify(color));
    }
});
function scene(pixel) {
    const width = 210,
        height = 160,
        data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...pixel(x, y), 255], 4 * (y * width + x));
    return { width, height, data };
}
test('Нет зёрен на синем фоне, при одиночной тени и на белом кадре', () => {
    for (const im of [
        scene((x, y) => (x + y < 190 ? [18, 24, 49] : [65, 85, 110])),
        scene((x, y) => (Math.hypot(x - 100, y - 80) < 50 ? [85, 80, 74] : [245, 235, 225])),
        scene(() => [255, 255, 255])
    ])
        assert.equal(analyze(im).length, 0);
});
const bean = (x, y) => ((x - 90) / 51) ** 2 + ((y - 77) / 48) ** 2 <= 1;
function shadowPhoto(spot) {
    return scene((x, y) =>
        bean(x, y)
            ? spot && Math.hypot(x - 75, y - 75) < 17
                ? [100, 115, 91]
                : [116, 72, 48]
            : Math.hypot(x - 102, y - 92) < 56
              ? [137, 126, 116]
              : [244, 231, 219]
    );
}
test('Тень, касающаяся зерна, остаётся за контуром', () => {
    const result = analyze(shadowPhoto(false));
    assert.equal(result.length, 1);
    assert.equal(result[0].suspicious, false);
    assert.ok(result[0].y + result[0].h <= 126);
});
test('При наличии тени пятно находится только внутри зерна', () => {
    const [g] = analyze(shadowPhoto(true));
    assert.ok(g.spot);
    assert.ok(g.spotPixels.every(p => bean(p % 210, Math.floor(p / 210))));
});
