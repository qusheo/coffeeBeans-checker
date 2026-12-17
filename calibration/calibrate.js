// Обратная калибровка: известная разметка -> поиск порогов -> минимизация ошибки.
// Не участвует в распознавании. PNG декодируется библиотекой, математика в JS.
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { analyze, defaults } from '../src/analysis.js';
const labels = JSON.parse(readFileSync(new URL('./labels.json', import.meta.url)));
const samples = Object.entries(labels).map(([id, label]) => ({
    id,
    label,
    image: PNG.sync.read(readFileSync(new URL(`./beans_${id}_defects.png`, import.meta.url)))
}));
const runs = [];
for (const spotDelta of [8, 12])
    for (const robustFactor of [0, 2.5])
        for (const thresholdOffset of [12, 24]) {
            const o = { ...defaults, spotDelta, robustFactor, thresholdOffset };
            const results = samples.map(s => ({
                ...s,
                grains: analyze(s.image, o)
            }));
            for (const spotPercent of [2, 3, 5, 8, 12])
                for (const chipPercent of [1, 2, 4]) {
                    const rows = results.map(({ id, label, grains }) => ({
                        id,
                        expected: label,
                        total: grains.length,
                        spot: grains.filter(g => g.spotRatio >= spotPercent).length,
                        chip: grains.filter(g => g.chipRatio >= chipPercent).length
                    }));
                    const loss = rows.reduce(
                        (sum, r) =>
                            sum +
                            2 * Math.abs(r.total - r.expected.total) +
                            Math.abs(r.spot - r.expected.spot) +
                            Math.abs(r.chip - r.expected.chip),
                        0
                    );
                    runs.push({
                        loss,
                        options: { ...o, spotPercent, chipPercent },
                        rows
                    });
                }
        }
runs.sort((a, b) => a.loss - b.loss);
writeFileSync(new URL('./result.json', import.meta.url), JSON.stringify(runs[0], null, 2));
console.log(runs[0]);
