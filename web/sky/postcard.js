// @ts-check
// Placeholder: replaced below once the live sky is settled.

/**
 * @param {{ history: import('../core/history.js').RepoHistory, sky: import('../core/sky-map.js').SkyMap, layout: import('./layout.js').SkyLayout, model: import('./model.js').SkyModel, scene: import('./scene.js').Scene, theme: import('./chart.js').Theme, time: number, width?: number, height?: number }} options
 * @returns {Promise<Blob>}
 */
export async function renderPostcard(options) {
  const canvas = document.createElement('canvas');
  canvas.width = options.width ?? 3000;
  canvas.height = options.height ?? 2000;
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty postcard'))), 'image/png'));
}
