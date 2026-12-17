<script setup>
import { ref, computed, nextTick } from 'vue';
import { analyze, defaults } from './analysis.js';
const source = ref(null),
    result = ref([]),
    options = ref({ ...defaults }),
    input = ref(null),
    output = ref(null),
    busy = ref(false),
    error = ref(''),
    ready = ref(false);
let original = null;
const suspects = computed(() => result.value.filter(x => x.suspicious));
const percentage = computed(() => (result.value.length ? ((100 * suspects.value.length) / result.value.length).toFixed(1) : '0.0'));
async function load(file) {
    if (!file || busy.value) return;
    original = null;
    source.value = null;
    error.value = '';
    ready.value = false;
    result.value = [];
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bitmap.width * scale));
        c.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(bitmap, 0, 0, c.width, c.height);
        bitmap.close();
        original = ctx.getImageData(0, 0, c.width, c.height);
        source.value = c.toDataURL();
        await nextTick();
        await run();
    } catch (e) {
        error.value = 'Не удалось обработать фото: ' + e.message;
    }
}
function paint(ctx, g, offsetX = 0, offsetY = 0) {
    for (const [pixels, color] of [
        [g.edge, g.suspicious ? '#ef4444' : '#16a34a'],
        [g.spot ? g.spotPixels : [], 'rgba(0,220,110,.65)'],
        [g.chip ? g.chipPixels : [], 'rgba(255,140,0,.7)']
    ]) {
        ctx.fillStyle = color;
        for (const p of pixels) ctx.fillRect((p % original.width) - offsetX, Math.floor(p / original.width) - offsetY, 1, 1);
    }
}
async function run() {
    if (!original || busy.value) return;
    busy.value = true;
    error.value = '';
    await nextTick();
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
        const grains = analyze(original, options.value);
        const c = output.value;
        c.width = original.width;
        c.height = original.height;
        const ctx = c.getContext('2d');
        ctx.putImageData(original, 0, 0);
        for (const g of grains) {
            paint(ctx, g);
            ctx.strokeStyle = g.suspicious ? '#ef4444' : '#16a34a';
            ctx.lineWidth = 2;
            ctx.strokeRect(g.x, g.y, g.w, g.h);
            ctx.font = 'bold 14px sans-serif';
            ctx.fillStyle = ctx.strokeStyle;
            ctx.fillText(String(g.id), g.x, Math.max(14, g.y - 3));
            if (g.suspicious) {
                const crop = document.createElement('canvas');
                crop.width = g.w;
                crop.height = g.h;
                const cc = crop.getContext('2d');
                cc.putImageData(original, -g.x, -g.y);
                g.preview = crop.toDataURL();
                paint(cc, g, g.x, g.y);
                g.marked = crop.toDataURL();
            }
        }
        result.value = grains;
        ready.value = true;
    } catch (e) {
        error.value = e.message;
    } finally {
        busy.value = false;
    }
}
</script>
<template src="./page.html"></template>
