module.exports = [
"[project]/node_modules/phaser/dist/phaser.esm.js [app-ssr] (ecmascript, async loader)", ((__turbopack_context__) => {

__turbopack_context__.v((parentImport) => {
    return Promise.all([
  "server/chunks/ssr/node_modules_phaser_dist_phaser_esm_0yop45j2d7753.js"
].map((chunk) => __turbopack_context__.l(chunk))).then(() => {
        return parentImport("[project]/node_modules/phaser/dist/phaser.esm.js [app-ssr] (ecmascript)");
    });
});
}),
"[project]/src/game/MatchScene.ts [app-ssr] (ecmascript, async loader)", ((__turbopack_context__) => {

__turbopack_context__.v((parentImport) => {
    return Promise.all([
  "server/chunks/ssr/node_modules_phaser_dist_phaser_esm_0yop45j2d7753.js",
  "server/chunks/ssr/node_modules_matter-js_build_matter_11a-hcumgti57.js",
  "server/chunks/ssr/src_1mzu-3haneg1i._.js"
].map((chunk) => __turbopack_context__.l(chunk))).then(() => {
        return parentImport("[project]/src/game/MatchScene.ts [app-ssr] (ecmascript)");
    });
});
}),
];