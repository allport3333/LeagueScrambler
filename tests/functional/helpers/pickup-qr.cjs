const assert = require('node:assert/strict');
const jsQR = require('jsqr');

async function decodeDisplayedQr(page, image, minimumSize = 190) {
    const screenshot = await image.screenshot({scale: 'css'});
    const pixels = await page.evaluate(async base64 => {
        const blob = await (await fetch('data:image/png;base64,' + base64)).blob();
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return {width: bitmap.width, height: bitmap.height,
            rgba: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data]};
    }, screenshot.toString('base64'));
    assert(pixels.width >= minimumSize, 'Displayed code should remain large enough to scan');
    assert(Math.abs(pixels.width - pixels.height) <= 1, 'Displayed code should be square');
    return jsQR(Uint8ClampedArray.from(pixels.rgba), pixels.width, pixels.height)?.data;
}

module.exports = {decodeDisplayedQr};
