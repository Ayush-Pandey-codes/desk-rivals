(globalThis["TURBOPACK"] || (globalThis["TURBOPACK"] = [])).push([typeof document === "object" ? document.currentScript : undefined,
"[project]/src/game/MatchScene.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "MatchScene",
    ()=>MatchScene
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$phaser$2f$dist$2f$phaser$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/phaser/dist/phaser.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/shared/pens.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/shared/physics.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$rules$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/shared/rules.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$audio$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/audio.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/render.ts [app-client] (ecmascript)");
;
;
;
;
;
;
const SEAT_COLORS = [
    0xf2c14e,
    0x5aa9ff,
    0xff6b6b,
    0x5fe0a0
];
const DESK_TEX_SCALE = 2;
const LIGHT = {
    x: -0.55,
    y: -0.83
};
function cloneState(s) {
    return {
        pens: s.pens.map((p)=>({
                ...p
            })),
        turn: s.turn,
        turnNumber: s.turnNumber,
        winner: s.winner
    };
}
function statesMatch(a, b) {
    if (a.length !== b.length) return false;
    for(let i = 0; i < a.length; i++){
        if (a[i].alive !== b[i].alive) return false;
        if (!a[i].alive) continue;
        if (Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y) > 1.5) return false;
        let da = Math.abs(a[i].angle - b[i].angle) % (Math.PI * 2);
        if (da > Math.PI) da = Math.PI * 2 - da;
        if (da > 0.02) return false;
    }
    return true;
}
class MatchScene extends __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$phaser$2f$dist$2f$phaser$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scene"] {
    setup;
    desk;
    state;
    pens = [];
    phase = "loading";
    paused = false;
    ready = false;
    reducedMotion = false;
    aim = null;
    aimDirty = false;
    preview = null;
    playback = null;
    resolvedTurn = 0;
    pending = [];
    floor = null;
    deskShadow;
    deskImg;
    warm;
    vignette;
    aimGfx;
    trailGfx;
    outlineGfx;
    sparks;
    baseZoom = 1;
    camY = 0;
    slideLevel = 0;
    hudScheduled = false;
    constructor(setup){
        super({
            key: "MatchScene"
        });
        this.setup = setup;
    }
    preload() {
        this.load.image("wood:oak", "/assets/desks/oak.jpg");
        this.load.image("floor", "/assets/desks/floor.jpg");
    }
    create() {
        this.desk = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["DESKS"][this.setup.config.deskId] ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["DESKS"].oak;
        this.state = cloneState(this.setup.state);
        this.reducedMotion = this.setup.reducedMotion;
        this.buildTextures();
        if (this.textures.exists("floor")) {
            this.floor = this.add.image(0, 0, "floor").setScrollFactor(0).setDepth(-20).setTint(0x5f574e);
        } else {
            this.add.rectangle(0, 0, 10, 10, 0x1c1712).setScrollFactor(0).setDepth(-20);
        }
        this.deskShadow = this.add.image(24, 42, `deskshadow:${this.desk.id}`).setDepth(-10).setAlpha(0.62).setScale(1);
        const origin = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["deskOrigin"])(this.desk);
        this.deskImg = this.add.image(0, 0, `desk:${this.desk.id}`).setOrigin(origin.x, origin.y).setDepth(0).setScale(1 / DESK_TEX_SCALE);
        const s = 1 / __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PEN_TEX_SCALE"];
        this.state.pens.forEach((p, index)=>{
            const spec = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PENS"][p.penId];
            if (!spec) return;
            const body = this.add.image(p.x, p.y, `pen:${p.penId}`).setScale(s).setRotation(p.angle).setDepth(10);
            const shadow = this.add.image(p.x + 5, p.y + 8, `penshadow:${p.penId}`).setScale(s).setRotation(p.angle).setDepth(5).setAlpha(0.4);
            const shine = this.add.image(p.x, p.y, `penspec:${p.penId}`).setScale(s).setRotation(p.angle).setDepth(11);
            let glow = null;
            if (spec.visual.glow) {
                glow = this.add.image(p.x, p.y, "fx:glow").setRotation(p.angle).setDepth(8).setBlendMode(__TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$phaser$2f$dist$2f$phaser$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["BlendModes"].ADD).setTint(__TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$phaser$2f$dist$2f$phaser$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Display"].Color.HexStringToColor(spec.visual.glow).color).setAlpha(0.28).setDisplaySize(spec.stats.length * 1.5, spec.stats.width * 5);
            }
            const pv = {
                id: p.id,
                index,
                seat: p.seat,
                spec,
                body,
                shadow,
                shine,
                glow,
                alive: p.alive,
                falling: false,
                x: p.x,
                y: p.y,
                angle: p.angle,
                trail: []
            };
            this.pens.push(pv);
            if (!p.alive) {
                body.setVisible(false);
                shadow.setVisible(false);
                shine.setVisible(false);
                glow?.setVisible(false);
            }
            this.posePen(pv, p.x, p.y, p.angle);
        });
        this.trailGfx = this.add.graphics().setDepth(6);
        this.outlineGfx = this.add.graphics().setDepth(12);
        this.aimGfx = this.add.graphics().setDepth(20);
        this.sparks = this.add.particles(0, 0, "fx:dot", {
            speed: {
                min: 60,
                max: 380
            },
            angle: {
                min: 0,
                max: 360
            },
            scale: {
                start: 0.55,
                end: 0
            },
            alpha: {
                start: 1,
                end: 0
            },
            lifespan: {
                min: 220,
                max: 480
            },
            blendMode: "ADD",
            emitting: false
        }).setDepth(30);
        this.warm = this.add.image(0, 0, "fx:warm").setScrollFactor(0).setDepth(40).setBlendMode(__TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$phaser$2f$dist$2f$phaser$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["BlendModes"].ADD).setAlpha(0.5);
        this.vignette = this.add.image(0, 0, "fx:vignette").setScrollFactor(0).setDepth(50);
        this.scale.on("resize", this.onResize, this);
        this.onResize();
        this.input.on("pointerdown", (pointer)=>this.onDown(pointer));
        this.input.on("pointermove", (pointer)=>this.onMove(pointer));
        this.input.on("pointerup", (pointer)=>this.onUp(pointer));
        this.input.on("pointerupoutside", (pointer)=>this.onUp(pointer));
        this.ready = true;
        this.phase = this.state.winner !== null ? "over" : this.isAiTurn() ? "thinking" : "aim";
        this.emitHud();
        const queued = this.pending;
        this.pending = [];
        for (const t of queued)this.applyAuthoritativeTurn(t);
    }
    buildTextures() {
        const tex = this.textures;
        const wood = tex.exists("wood:oak") ? tex.get("wood:oak").getSourceImage() : null;
        const deskKey = `desk:${this.desk.id}`;
        if (!tex.exists(deskKey)) tex.addCanvas(deskKey, (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderDeskCanvas"])(this.desk, DESK_TEX_SCALE, wood));
        const shadowKey = `deskshadow:${this.desk.id}`;
        if (!tex.exists(shadowKey)) tex.addCanvas(shadowKey, (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderDeskShadowCanvas"])(this.desk, 1));
        for (const p of this.state.pens){
            const spec = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PENS"][p.penId];
            if (!spec || tex.exists(`pen:${p.penId}`)) continue;
            tex.addCanvas(`pen:${p.penId}`, (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderPenCanvas"])(spec));
            tex.addCanvas(`penshadow:${p.penId}`, (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderPenShadowCanvas"])(spec));
            tex.addCanvas(`penspec:${p.penId}`, (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderPenSpecCanvas"])(spec));
        }
        if (!tex.exists("fx:dot")) tex.addCanvas("fx:dot", (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderDotCanvas"])());
        if (!tex.exists("fx:glow")) tex.addCanvas("fx:glow", (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderGlowCanvas"])());
        if (!tex.exists("fx:vignette")) tex.addCanvas("fx:vignette", (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderVignetteCanvas"])());
        if (!tex.exists("fx:warm")) tex.addCanvas("fx:warm", (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["renderWarmCanvas"])());
    }
    onResize() {
        const vw = this.scale.width;
        const vh = this.scale.height;
        const portrait = vh > vw;
        const top = portrait ? 132 : 96;
        const bottom = portrait ? 150 : 104;
        const zoom = Math.min(vw / (this.desk.width + 110), (vh - top - bottom) / (this.desk.height + 64));
        this.baseZoom = Math.max(0.12, zoom);
        this.camY = (bottom - top) / (2 * this.baseZoom);
        const cam = this.cameras.main;
        this.tweens.killTweensOf(cam);
        cam.setZoom(this.baseZoom);
        cam.centerOn(0, this.camY);
        this.floor?.setPosition(vw / 2, vh / 2).setDisplaySize(vw / this.baseZoom + 30, vh / this.baseZoom + 30);
        this.vignette.setPosition(vw / 2, vh / 2).setDisplaySize(vw / this.baseZoom + 4, vh / this.baseZoom + 4);
        this.warm.setPosition(vw * 0.3, vh * 0.28).setDisplaySize(vw / this.baseZoom * 1.4, vh / this.baseZoom * 1.4);
    }
    posePen(pv, x, y, angle) {
        pv.x = x;
        pv.y = y;
        pv.angle = angle;
        pv.body.setPosition(x, y).setRotation(angle);
        pv.shadow.setPosition(x + 5, y + 8).setRotation(angle);
        // The specular streak slides across the barrel with the light direction.
        const nx = -Math.sin(angle);
        const ny = Math.cos(angle);
        const dot = nx * LIGHT.x + ny * LIGHT.y;
        const off = (pv.spec.stats.width / 2 - pv.spec.stats.width * 0.24) * dot;
        pv.shine.setPosition(x + nx * off, y + ny * off).setRotation(angle).setAlpha(Math.min(0.6, Math.pow(Math.abs(dot), 0.8) * 0.6));
        pv.glow?.setPosition(x, y).setRotation(angle);
    }
    isAiTurn() {
        return this.setup.config.seats.find((s)=>s.seat === this.state.turn)?.kind === "ai";
    }
    emitHud() {
        this.setup.callbacks.onHud({
            phase: this.phase,
            power: this.aim?.power ?? 0,
            aiming: !!this.aim,
            paused: this.paused
        });
    }
    /** Throttle HUD updates to one per animation frame so rapid pointer moves don't
   *  force React to reconcile the whole match view at input rate. */ emitHudThrottled() {
        if (this.hudScheduled) return;
        this.hudScheduled = true;
        requestAnimationFrame(()=>{
            this.hudScheduled = false;
            this.emitHud();
        });
    }
    /* ------------------------------------------------------------ input */ pick(pointer) {
        const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        let best = null;
        let bestD = Infinity;
        for (const pv of this.pens){
            if (!pv.alive || pv.seat !== this.state.turn) continue;
            const d = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["distanceToPen"])({
                id: pv.id,
                seat: pv.seat,
                penId: pv.spec.id,
                x: pv.x,
                y: pv.y,
                angle: pv.angle,
                alive: true
            }, pv.spec, wp.x, wp.y);
            const limit = pv.spec.stats.width / 2 + (pointer.wasTouch ? 22 : 10) / this.baseZoom;
            if (d < limit && d < bestD) {
                best = pv;
                bestD = d;
            }
        }
        return best;
    }
    onDown(pointer) {
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$audio$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["audio"].unlock();
        if (!this.ready || this.paused || this.phase !== "aim") return;
        if (!this.setup.mySeats.includes(this.state.turn)) return;
        const pv = this.pick(pointer);
        if (!pv) return;
        const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const half = pv.spec.stats.length / 2;
        const grabT = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["grabParam"])({
            id: pv.id,
            seat: pv.seat,
            penId: pv.spec.id,
            x: pv.x,
            y: pv.y,
            angle: pv.angle,
            alive: true
        }, pv.spec, wp.x, wp.y);
        this.aim = {
            pen: pv,
            grabT,
            gx: pv.x + Math.cos(pv.angle) * half * grabT,
            gy: pv.y + Math.sin(pv.angle) * half * grabT,
            px: wp.x,
            py: wp.y,
            power: 0,
            angle: 0,
            valid: false
        };
        this.preview = null;
        this.emitHud();
    }
    onMove(pointer) {
        const aim = this.aim;
        if (!aim) {
            if (this.ready && this.phase === "aim" && this.setup.mySeats.includes(this.state.turn)) {
                this.game.canvas.style.cursor = this.pick(pointer) ? "grab" : "default";
            } else {
                this.game.canvas.style.cursor = "default";
            }
            return;
        }
        const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const dx = wp.x - aim.gx;
        const dy = wp.y - aim.gy;
        const len = Math.hypot(dx, dy);
        const power = Math.min(1, len / __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["MAX_DRAG"]);
        if (Math.abs(power - aim.power) > 0.01) this.emitHudThrottled();
        aim.px = wp.x;
        aim.py = wp.y;
        aim.power = power;
        aim.valid = power >= __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["MIN_POWER"];
        if (len > 0.001) aim.angle = Math.atan2(-dy, -dx);
        this.aimDirty = true;
        this.game.canvas.style.cursor = "grabbing";
    }
    onUp(_pointer) {
        const aim = this.aim;
        if (!aim) return;
        this.aim = null;
        this.preview = null;
        this.game.canvas.style.cursor = "default";
        if (!aim.valid || this.paused || this.phase !== "aim") {
            this.emitHud();
            return;
        }
        const flick = {
            penId: aim.pen.id,
            grabT: aim.grabT,
            angle: aim.angle,
            power: aim.power
        };
        this.predict(flick);
        this.setup.callbacks.onFlick(flick, this.state.turnNumber);
    }
    computePreview(aim) {
        if (!aim.valid) return null;
        const flick = {
            penId: aim.pen.id,
            grabT: aim.grabT,
            angle: aim.angle,
            power: Math.max(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["MIN_POWER"], aim.power)
        };
        const sim = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["simulateTurn"])(this.state, flick, this.desk, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PENS"], {
            maxTicks: 72
        });
        const firstHit = sim.events.find((e)=>e.type === "hit" || e.type === "rail");
        const endTick = Math.max(0, Math.min(sim.ticks, firstHit ? firstHit.tick : sim.ticks));
        const tr = sim.tracks[aim.pen.index];
        if (!tr || tr.length < 3) return null;
        const points = [];
        for(let t = 6; t <= endTick; t += 6){
            points.push({
                x: tr[t * 3],
                y: tr[t * 3 + 1],
                a: 0.85 - 0.5 * (t / 72)
            });
        }
        return {
            points,
            ghost: {
                x: tr[endTick * 3],
                y: tr[endTick * 3 + 1],
                angle: tr[endTick * 3 + 2]
            },
            impact: firstHit ? {
                x: firstHit.x,
                y: firstHit.y
            } : null
        };
    }
    /* --------------------------------------------------------- playback */ predict(flick) {
        const sim = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["simulateTurn"])(this.state, flick, this.desk, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PENS"]);
        const after = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$rules$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["applySimToState"])(this.state, sim);
        const local = {
            turnNumber: this.state.turnNumber,
            seat: this.state.turn,
            flick,
            ticks: sim.ticks,
            stride: 1,
            frames: [],
            events: sim.events,
            pens: after.pens,
            turn: after.turn,
            winner: after.winner,
            matchOver: after.winner !== null || (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$rules$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["isMatchOver"])(after)
        };
        this.startPlayback(local, sim.tracks, sim.events, sim.ticks);
    }
    startPlayback(turn, tracks, events, ticks) {
        this.phase = "resolving";
        this.aim = null;
        this.preview = null;
        const outs = events.filter((e)=>e.type === "out");
        const slow = [];
        outs.forEach((e, i)=>{
            const final = turn.matchOver && i === outs.length - 1;
            slow.push(final ? {
                from: e.tick - 110,
                to: e.tick + 170,
                scale: 0.22
            } : {
                from: e.tick - 45,
                to: e.tick + 80,
                scale: 0.4
            });
        });
        this.playback = {
            turn,
            before: this.state.pens.map((p)=>({
                    ...p
                })),
            tracks,
            events,
            ticks,
            head: 0,
            evIndex: 0,
            slow,
            done: false
        };
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$audio$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["audio"].flick(turn.flick.power);
        this.emitHud();
    }
    zoomTo(factor, duration, hold = 0) {
        if (this.reducedMotion) return;
        const cam = this.cameras.main;
        this.tweens.killTweensOf(cam);
        this.tweens.add({
            targets: cam,
            zoom: this.baseZoom * factor,
            duration,
            hold,
            yoyo: factor > 1,
            ease: "Sine.easeInOut"
        });
    }
    stepPlayback(pb, delta) {
        let scale = 1;
        for (const s of pb.slow){
            if (pb.head >= s.from && pb.head <= s.to) scale = Math.min(scale, s.scale);
        }
        const dt = Math.min(delta, 50) / 1000;
        pb.head += dt * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TICK_HZ"] * scale;
        const h = Math.min(pb.head, pb.ticks);
        const i0 = Math.floor(h);
        const i1 = Math.min(i0 + 1, pb.ticks);
        const f = h - i0;
        let maxSpeed = 0;
        for (const pv of this.pens){
            if (!pv.alive) continue;
            const tr = pb.tracks[pv.index];
            if (!tr || tr.length < 3) continue;
            const o0 = i0 * 3;
            const o1 = i1 * 3;
            const x = tr[o0] + (tr[o1] - tr[o0]) * f;
            const y = tr[o0 + 1] + (tr[o1 + 1] - tr[o0 + 1]) * f;
            const a = tr[o0 + 2] + (tr[o1 + 2] - tr[o0 + 2]) * f;
            const speed = Math.hypot(x - pv.x, y - pv.y) * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TICK_HZ"];
            if (speed > maxSpeed) maxSpeed = speed;
            this.posePen(pv, x, y, a);
        }
        this.slideLevel = maxSpeed / 2600;
        while(pb.evIndex < pb.events.length && pb.events[pb.evIndex].tick <= pb.head){
            this.fireEvent(pb.events[pb.evIndex], pb.turn, pb.events, pb.evIndex);
            pb.evIndex++;
        }
        if (pb.head >= pb.ticks) this.finishPlayback(pb);
    }
    fireEvent(e, turn, events, index) {
        if (e.type === "out") {
            const pv = this.pens.find((p)=>p.id === e.a);
            if (pv) this.fallOff(pv, e);
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$audio$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["audio"].fall();
            const isLastOut = events.findIndex((x)=>x.type === "out") === events.lastIndexOf(e);
            if (turn.matchOver && isLastOut) {
                if (!this.reducedMotion) this.cameras.main.shake(280, 0.008);
                this.zoomTo(1.1, 520, 500);
                this.floatText("KNOCKOUT!", e.x, e.y - 30, 44);
            }
            return;
        }
        const k = Math.min(1, e.strength / 2200);
        this.sparks.explode(Math.round(4 + k * 14), e.x, e.y);
        if (!this.reducedMotion) this.cameras.main.shake(90 + k * 140, 0.0015 + k * 0.006);
        const a = this.pens.find((p)=>p.id === e.a);
        const b = e.b ? this.pens.find((p)=>p.id === e.b) : undefined;
        const metal = [
            a?.spec,
            b?.spec
        ].some((s)=>s && (s.visual.material === "metal" || s.visual.material === "gold"));
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$audio$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["audio"].hit(e.strength, e.type === "rail" || metal ? "metal" : "plastic");
        if (!this.reducedMotion) {
            const ring = this.add.graphics({
                x: e.x,
                y: e.y
            }).setDepth(28);
            ring.lineStyle(3, 0xfff0c8, 0.85);
            ring.strokeCircle(0, 0, 10);
            this.tweens.add({
                targets: ring,
                scale: 3 + k * 5,
                alpha: 0,
                duration: 260,
                onComplete: ()=>ring.destroy()
            });
        }
    }
    floatText(text, x, y, size = 30) {
        if (this.reducedMotion) return;
        const label = this.add.text(x, y, text, {
            fontFamily: "Cinzel, Georgia, serif",
            fontSize: `${size}px`,
            fontStyle: "bold",
            color: "#ffd978",
            stroke: "#1a1208",
            strokeThickness: 6
        }).setOrigin(0.5).setDepth(35).setScale(1 / this.baseZoom);
        this.tweens.add({
            targets: label,
            y: y - 70,
            alpha: 0,
            duration: 1100,
            ease: "Cubic.easeOut",
            onComplete: ()=>label.destroy()
        });
    }
    fallOff(pv, e) {
        if (!pv.alive) return;
        pv.alive = false;
        pv.falling = true;
        pv.trail.length = 0;
        let dx = e?.vx ?? 0;
        let dy = e?.vy ?? 0;
        let len = Math.hypot(dx, dy);
        if (len < 1) {
            dx = pv.x;
            dy = pv.y;
            len = Math.hypot(dx, dy) || 1;
        }
        dx /= len;
        dy /= len;
        const dist = 120 + Math.min(170, (e?.strength ?? 300) * 0.08);
        const spin = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random());
        const moving = [
            pv.body,
            pv.shine
        ];
        this.tweens.add({
            targets: moving,
            x: `+=${dx * dist}`,
            y: `+=${dy * dist + 70}`,
            rotation: `+=${spin}`,
            scale: "*=0.5",
            alpha: 0,
            duration: 950,
            ease: "Cubic.easeIn",
            onComplete: ()=>{
                pv.falling = false;
                for (const t of moving)t.setVisible(false);
            }
        });
        this.tweens.add({
            targets: pv.shadow,
            x: `+=${dx * dist * 1.5 + 14}`,
            y: `+=${dy * dist * 1.5 + 110}`,
            scale: "*=0.42",
            alpha: 0,
            duration: 950,
            ease: "Cubic.easeIn",
            onComplete: ()=>pv.shadow.setVisible(false)
        });
        if (pv.glow) {
            this.tweens.add({
                targets: pv.glow,
                alpha: 0,
                duration: 400,
                onComplete: ()=>pv.glow?.setVisible(false)
            });
        }
        this.floatText("OUT!", pv.x, pv.y);
    }
    showPen(pv, p) {
        const s = 1 / __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$render$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PEN_TEX_SCALE"];
        this.tweens.killTweensOf([
            pv.body,
            pv.shadow,
            pv.shine,
            pv.glow
        ].filter(Boolean));
        pv.alive = p.alive;
        pv.falling = false;
        pv.trail.length = 0;
        pv.body.setVisible(p.alive).setAlpha(1).setScale(s);
        pv.shadow.setVisible(p.alive).setAlpha(0.4).setScale(s);
        pv.shine.setVisible(p.alive).setScale(s);
        if (pv.glow) pv.glow.setVisible(p.alive).setAlpha(0.28);
        if (p.alive) this.posePen(pv, p.x, p.y, p.angle);
    }
    restorePoses(pens) {
        for (const pv of this.pens){
            const p = pens[pv.index];
            if (p) this.showPen(pv, p);
        }
    }
    finishPlayback(pb) {
        pb.done = true;
        this.playback = null;
        this.slideLevel = 0;
        const t = pb.turn;
        this.state = {
            pens: t.pens.map((p)=>({
                    ...p
                })),
            turn: t.turn,
            turnNumber: t.turnNumber + 1,
            winner: t.winner
        };
        for (const pv of this.pens){
            const p = this.state.pens[pv.index];
            if (!p) continue;
            if (!p.alive) {
                if (pv.alive) this.fallOff(pv, null);
                continue;
            }
            if (!pv.alive || pv.falling) {
                this.showPen(pv, p);
                continue;
            }
            const d = Math.hypot(p.x - pv.x, p.y - pv.y);
            if (d > 0.5 || Math.abs(p.angle - pv.angle) > 0.005) {
                const from = {
                    x: pv.x,
                    y: pv.y,
                    angle: pv.angle
                };
                const proxy = {
                    k: 0
                };
                this.tweens.add({
                    targets: proxy,
                    k: 1,
                    duration: Math.min(380, 140 + d * 4),
                    ease: "Sine.easeOut",
                    onUpdate: ()=>{
                        if (!pv.alive) return;
                        this.posePen(pv, from.x + (p.x - from.x) * proxy.k, from.y + (p.y - from.y) * proxy.k, from.angle + (p.angle - from.angle) * proxy.k);
                    }
                });
            } else {
                this.posePen(pv, p.x, p.y, p.angle);
            }
        }
        this.phase = t.matchOver ? "over" : this.isAiTurn() ? "thinking" : "aim";
        this.zoomTo(1, 400);
        this.emitHud();
        this.setup.callbacks.onTurnEnd(t);
    }
    /* ------------------------------------------------------ public API */ /** Reconcile an authoritative turn result from the server. */ applyAuthoritativeTurn(turn) {
        if (!this.ready) {
            this.pending.push(turn);
            return;
        }
        if (turn.turnNumber <= this.resolvedTurn) return;
        this.resolvedTurn = turn.turnNumber;
        const pb = this.playback;
        if (pb && !pb.done && pb.turn.turnNumber === turn.turnNumber) {
            if (statesMatch(pb.turn.pens, turn.pens)) {
                // Our prediction agrees with the server – keep the smooth playback.
                pb.turn = turn;
                return;
            }
            // Different engine rounding produced a different outcome: replay the
            // authoritative frames so the player always sees the server's truth.
            this.restorePoses(pb.before);
            this.startPlayback(turn, (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["decodeFrames"])(turn.frames, turn.pens.length, turn.ticks, turn.stride), turn.events, turn.ticks);
            return;
        }
        if (pb && !pb.done) this.finishPlayback(pb);
        if (this.state.turnNumber !== turn.turnNumber) {
            // We missed a turn (e.g. we were offline): rebuild from the frames.
            const tracks = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["decodeFrames"])(turn.frames, turn.pens.length, turn.ticks, turn.stride);
            this.restorePoses(this.pens.map((pv)=>({
                    ...turn.pens[pv.index],
                    x: tracks[pv.index][0],
                    y: tracks[pv.index][1],
                    angle: tracks[pv.index][2]
                })));
            this.startPlayback(turn, tracks, turn.events, turn.ticks);
            return;
        }
        const sim = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["simulateTurn"])(this.state, turn.flick, this.desk, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PENS"]);
        if (statesMatch(sim.final, turn.pens)) {
            this.startPlayback(turn, sim.tracks, sim.events, sim.ticks);
        } else {
            this.startPlayback(turn, (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["decodeFrames"])(turn.frames, turn.pens.length, turn.ticks, turn.stride), turn.events, turn.ticks);
        }
    }
    /** Drop any local prediction and snap to an authoritative state. */ syncState(state, status) {
        if (!this.ready) return;
        this.playback = null;
        this.aim = null;
        this.preview = null;
        this.slideLevel = 0;
        this.state = cloneState(state);
        this.resolvedTurn = Math.max(this.resolvedTurn, state.turnNumber - 1);
        this.restorePoses(state.pens);
        this.phase = status !== "active" || state.winner !== null ? "over" : this.isAiTurn() ? "thinking" : "aim";
        this.zoomTo(1, 300);
        this.emitHud();
    }
    setPaused(paused) {
        this.paused = paused;
        if (paused) this.slideLevel = 0;
        this.emitHud();
    }
    setReducedMotion(reduced) {
        this.reducedMotion = reduced;
    }
    /* ------------------------------------------------------------ frame */ drawOutlines(time) {
        this.outlineGfx.clear();
        if (this.phase !== "aim" || this.paused || !this.setup.mySeats.includes(this.state.turn)) return;
        const pulse = 0.45 + 0.3 * Math.sin(time * 0.006);
        const color = SEAT_COLORS[this.state.turn % SEAT_COLORS.length];
        for (const pv of this.pens){
            if (!pv.alive || pv.seat !== this.state.turn || this.aim?.pen === pv) continue;
            const L = pv.spec.stats.length + 9;
            const W = pv.spec.stats.width + 9;
            this.outlineGfx.lineStyle(2.4 / this.baseZoom, color, pulse);
            this.outlineGfx.save();
            this.outlineGfx.translateCanvas(pv.x, pv.y);
            this.outlineGfx.rotateCanvas(pv.angle);
            this.outlineGfx.strokeRoundedRect(-L / 2, -W / 2, L, W, W / 2);
            this.outlineGfx.restore();
        }
    }
    drawAim() {
        this.aimGfx.clear();
        const a = this.aim;
        if (!a) return;
        if (this.aimDirty) {
            this.aimDirty = false;
            this.preview = this.computePreview(a);
        }
        const g = this.aimGfx;
        const z = this.baseZoom;
        g.lineStyle(2 / z, 0xffffff, 0.4);
        g.lineBetween(a.gx, a.gy, a.px, a.py);
        g.lineStyle(2 / z, 0xffffff, 0.85);
        g.strokeCircle(a.px, a.py, 9 / z);
        const color = a.power < 0.5 ? 0x6fe38a : a.power < 0.85 ? 0xf2c14e : 0xff5a4d;
        g.lineStyle(3 / z, color, 0.9);
        g.strokeCircle(a.gx, a.gy, (16 + a.power * 12) / z);
        const pv = this.preview;
        if (!pv) return;
        for (const pt of pv.points){
            g.fillStyle(0xffffff, pt.a);
            g.fillCircle(pt.x, pt.y, 2.8 / z);
        }
        const L = a.pen.spec.stats.length;
        const W = a.pen.spec.stats.width;
        g.lineStyle(1.6 / z, color, 0.8);
        g.save();
        g.translateCanvas(pv.ghost.x, pv.ghost.y);
        g.rotateCanvas(pv.ghost.angle);
        g.strokeRoundedRect(-L / 2, -W / 2, L, W, W / 2);
        g.restore();
        if (pv.impact) {
            g.lineStyle(2 / z, 0xffffff, 0.95);
            g.strokeCircle(pv.impact.x, pv.impact.y, 7 / z);
        }
    }
    drawTrails() {
        this.trailGfx.clear();
        if (this.reducedMotion) return;
        for (const pv of this.pens){
            const trail = pv.trail;
            if (!pv.alive) {
                trail.length = 0;
                continue;
            }
            const last = trail[trail.length - 1];
            if (!last || Math.hypot(pv.x - last.x, pv.y - last.y) > 5) {
                trail.push({
                    x: pv.x,
                    y: pv.y
                });
                if (trail.length > 14) trail.shift();
            } else if (trail.length > 1 && last) {
                const speed = Math.hypot(pv.x - last.x, pv.y - last.y) * 60;
                if (speed < 200) trail.shift();
            }
            for(let i = 1; i < trail.length; i++){
                const k = i / trail.length;
                this.trailGfx.lineStyle(pv.spec.stats.width * 0.8 * k, 0xfff1d0, 0.2 * k);
                this.trailGfx.lineBetween(trail[i - 1].x, trail[i - 1].y, trail[i].x, trail[i].y);
            }
        }
    }
    update(time, delta) {
        if (!this.ready) return;
        this.drawOutlines(time);
        this.drawAim();
        const pb = this.playback;
        if (pb && !pb.done && !this.paused) this.stepPlayback(pb, delta);
        this.drawTrails();
        for (const pv of this.pens){
            if (pv.glow && pv.alive) pv.glow.setAlpha(0.22 + 0.1 * Math.sin(time * 0.004));
        }
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$audio$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["audio"].setSlide(this.paused ? 0 : this.slideLevel);
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/shared/physics.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "DT",
    ()=>DT,
    "DT_MS",
    ()=>DT_MS,
    "FRAME_STRIDE",
    ()=>FRAME_STRIDE,
    "GRAVITY",
    ()=>GRAVITY,
    "MAX_DRAG",
    ()=>MAX_DRAG,
    "MAX_SPIN",
    ()=>MAX_SPIN,
    "MAX_TICKS",
    ()=>MAX_TICKS,
    "MIN_POWER",
    ()=>MIN_POWER,
    "REST_TICKS",
    ()=>REST_TICKS,
    "SPIN_ARM",
    ()=>SPIN_ARM,
    "SPIN_FRICTION",
    ()=>SPIN_FRICTION,
    "STOP_SPEED",
    ()=>STOP_SPEED,
    "STOP_SPIN",
    ()=>STOP_SPIN,
    "TICK_HZ",
    ()=>TICK_HZ,
    "bodyWidth",
    ()=>bodyWidth,
    "decodeFrames",
    ()=>decodeFrames,
    "distanceToPen",
    ()=>distanceToPen,
    "encodeFrames",
    ()=>encodeFrames,
    "grabParam",
    ()=>grabParam,
    "simulateTurn",
    ()=>simulateTurn
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$matter$2d$js$2f$build$2f$matter$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/matter-js/build/matter.js [app-client] (ecmascript)");
;
const TICK_HZ = 240;
const DT = 1 / TICK_HZ;
const DT_MS = 1000 / TICK_HZ;
const GRAVITY = 9800;
const MAX_TICKS = TICK_HZ * 6;
const MAX_SPIN = 18;
const SPIN_ARM = 0.42;
const SPIN_FRICTION = 1.15;
const STOP_SPEED = 6;
const STOP_SPIN = 0.1;
const REST_TICKS = 8;
const MIN_POWER = 0.05;
const MAX_DRAG = 210;
const FRAME_STRIDE = 8;
const { Engine, Bodies, Body, Composite, Events } = __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$matter$2d$js$2f$build$2f$matter$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["default"];
function addRails(world, desk) {
    const hw = desk.width / 2;
    const hh = desk.height / 2;
    const T = 60;
    const opts = {
        isStatic: true,
        friction: 3,
        frictionStatic: 0.5,
        restitution: 0.55,
        label: "rail"
    };
    if (desk.rails.left) Composite.add(world, Bodies.rectangle(-hw - T / 2, 0, T, desk.height + T * 2, opts));
    if (desk.rails.right) Composite.add(world, Bodies.rectangle(hw + T / 2, 0, T, desk.height + T * 2, opts));
    if (desk.rails.top) Composite.add(world, Bodies.rectangle(0, -hh - T / 2, desk.width + T * 2, T, opts));
    if (desk.rails.bottom) Composite.add(world, Bodies.rectangle(0, hh + T / 2, desk.width + T * 2, T, opts));
}
function bodyWidth(spec) {
    return Math.max(spec.stats.width, 13) + 1;
}
function makePenBody(p, spec) {
    const L = spec.stats.length;
    const W = bodyWidth(spec);
    const body = Bodies.rectangle(p.x, p.y, L, W, {
        angle: p.angle,
        chamfer: {
            radius: Math.min(W / 2 - 0.5, 6)
        },
        // Matter's contact friction is expressed per base step; 3.0 corresponds to
        // roughly 0.19 of tangential slip removed per 1/60s at our 240Hz tick.
        friction: 3,
        frictionStatic: 0.5,
        restitution: spec.stats.restitution,
        frictionAir: 0,
        slop: 0.02,
        label: p.id
    });
    Body.setMass(body, spec.stats.mass);
    // Matter scales velocities by body.deltaTime; make sure it matches our tick
    // before the first engine step so setVelocity() uses the right units.
    body.deltaTime = DT_MS;
    return body;
}
function applyFlick(e, flick) {
    const b = e.body;
    const s = e.spec.stats;
    const v0 = s.power * flick.power;
    const dx = Math.cos(flick.angle);
    const dy = Math.sin(flick.angle);
    // Launch velocity (pens are always at rest when flicked).
    const vx = b.velocity.x * 60 + dx * v0;
    const vy = b.velocity.y * 60 + dy * v0;
    Body.setVelocity(b, {
        x: vx / 60,
        y: vy / 60
    });
    // Off-centre grabs impart spin: dOmega = (r x J) / I.
    const half = s.length / 2;
    const rx = Math.cos(b.angle) * half * flick.grabT;
    const ry = Math.sin(b.angle) * half * flick.grabT;
    const inertia = s.mass * (s.length * s.length + s.width * s.width) / 12;
    const cross = rx * dy - ry * dx;
    let w = b.angularVelocity * 60 + cross * s.mass * v0 * SPIN_ARM / inertia;
    if (w > MAX_SPIN) w = MAX_SPIN;
    if (w < -MAX_SPIN) w = -MAX_SPIN;
    Body.setAngularVelocity(b, w / 60);
}
/** Coulomb sliding friction against the desk plus a little air drag. */ function applyDeskFriction(b, spec) {
    const s = spec.stats;
    const vx = b.velocity.x * 60;
    const vy = b.velocity.y * 60;
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed > 0) {
        let ns = speed * (1 - s.airDrag * DT) - s.friction * GRAVITY * DT;
        if (ns < STOP_SPEED) ns = 0;
        const k = ns / speed;
        Body.setVelocity(b, {
            x: vx * k / 60,
            y: vy * k / 60
        });
    }
    const w = b.angularVelocity * 60;
    if (w !== 0) {
        const alpha = 3 * s.friction * GRAVITY * SPIN_FRICTION / s.length;
        let nw = w * (1 - s.airDrag * DT) - (w > 0 ? alpha : -alpha) * DT;
        if (nw < STOP_SPIN && nw > -STOP_SPIN) nw = 0;
        Body.setAngularVelocity(b, nw / 60);
    }
}
function simulateTurn(state, flick, desk, pens, opts = {}) {
    const maxTicks = opts.maxTicks ?? MAX_TICKS;
    const record = opts.record ?? true;
    const engine = Engine.create({
        enableSleeping: false,
        positionIterations: 8,
        velocityIterations: 6
    });
    engine.gravity.x = 0;
    engine.gravity.y = 0;
    engine.gravity.scale = 0;
    addRails(engine.world, desk);
    const byBody = new Map();
    const entries = [];
    const tracks = [];
    const n = state.pens.length;
    for(let i = 0; i < n; i++){
        const p = state.pens[i];
        const spec = pens[p.penId];
        const tr = record ? new Float32Array((maxTicks + 1) * 3) : new Float32Array(0);
        tracks.push(tr);
        if (!p.alive || !spec) {
            entries.push(null);
            continue;
        }
        const body = makePenBody(p, spec);
        Composite.add(engine.world, body);
        const e = {
            index: i,
            state: p,
            spec,
            body,
            alive: true,
            exitX: p.x,
            exitY: p.y
        };
        entries.push(e);
        byBody.set(body.id, e);
        if (record) {
            tr[0] = p.x;
            tr[1] = p.y;
            tr[2] = p.angle;
        }
    }
    const events = [];
    let tick = 0;
    Events.on(engine, "collisionStart", (ev)=>{
        for (const pair of ev.pairs){
            const a = byBody.get(pair.bodyA.id);
            const b = byBody.get(pair.bodyB.id);
            const normal = pair.collision.normal;
            // During collisionStart Matter still exposes per-step velocities, so read
            // them through getVelocity() which normalises to the 60Hz base step.
            const va = Body.getVelocity(pair.bodyA);
            const vb = Body.getVelocity(pair.bodyB);
            const rel = ((va.x - vb.x) * normal.x + (va.y - vb.y) * normal.y) * 60;
            const strength = Math.abs(rel);
            if (strength < 30) continue;
            const c = pair.collision;
            const pt = c.supportCount > 0 ? c.supports[0] : null;
            const x = pt ? pt.x : (pair.bodyA.position.x + pair.bodyB.position.x) / 2;
            const y = pt ? pt.y : (pair.bodyA.position.y + pair.bodyB.position.y) / 2;
            const first = a ?? b;
            if (!first) continue;
            events.push({
                type: a && b ? "hit" : "rail",
                tick,
                a: first.state.id,
                b: a && b ? b.state.id : undefined,
                x,
                y,
                strength
            });
        }
    });
    const target = entries[state.pens.findIndex((p)=>p.id === flick.penId)];
    if (!target) {
        return {
            ticks: 0,
            tracks,
            events,
            final: state.pens.map((p)=>({
                    ...p
                }))
        };
    }
    applyFlick(target, flick);
    const hw = desk.width / 2;
    const hh = desk.height / 2;
    let rest = 0;
    let ticks = 0;
    for(let t = 1; t <= maxTicks; t++){
        tick = t;
        ticks = t;
        for (const e of entries){
            if (e && e.alive) applyDeskFriction(e.body, e.spec);
        }
        Engine.update(engine, DT_MS);
        let moving = false;
        for (const e of entries){
            if (!e) continue;
            const b = e.body;
            if (e.alive) {
                const x = b.position.x;
                const y = b.position.y;
                if (x < -hw || x > hw || y < -hh || y > hh) {
                    // Centre of mass has crossed the edge: the pen tips off the desk.
                    e.alive = false;
                    e.exitX = x;
                    e.exitY = y;
                    events.push({
                        type: "out",
                        tick: t,
                        a: e.state.id,
                        x,
                        y,
                        strength: Math.sqrt(b.velocity.x * b.velocity.x + b.velocity.y * b.velocity.y) * 60,
                        vx: b.velocity.x * 60,
                        vy: b.velocity.y * 60
                    });
                    Composite.remove(engine.world, b);
                } else if (b.velocity.x !== 0 || b.velocity.y !== 0 || b.angularVelocity !== 0) {
                    moving = true;
                }
            }
            if (record) {
                const tr = tracks[e.index];
                const o = t * 3;
                tr[o] = e.alive ? b.position.x : e.exitX;
                tr[o + 1] = e.alive ? b.position.y : e.exitY;
                tr[o + 2] = b.angle;
            }
        }
        if (!moving) {
            if (++rest >= REST_TICKS) break;
        } else {
            rest = 0;
        }
    }
    const final = state.pens.map((p, i)=>{
        const e = entries[i];
        if (!e) return {
            ...p
        };
        const angle = e.body.angle;
        if (e.alive) {
            return {
                id: p.id,
                seat: p.seat,
                penId: p.penId,
                x: e.body.position.x,
                y: e.body.position.y,
                angle,
                alive: true
            };
        }
        return {
            id: p.id,
            seat: p.seat,
            penId: p.penId,
            x: e.exitX,
            y: e.exitY,
            angle,
            alive: false
        };
    });
    return {
        ticks,
        tracks: record ? tracks.map((tr)=>tr.slice(0, (ticks + 1) * 3)) : tracks,
        events,
        final
    };
}
const r2 = (v)=>Math.round(v * 100) / 100;
const r4 = (v)=>Math.round(v * 10000) / 10000;
function encodeFrames(tracks, ticks, stride) {
    const n = tracks.length;
    const out = [];
    const samples = Math.floor(ticks / stride) + 1;
    for(let s = 0; s < samples; s++){
        const o = s * stride * 3;
        for(let i = 0; i < n; i++){
            const tr = tracks[i];
            out.push(r2(tr[o]), r2(tr[o + 1]), r4(tr[o + 2]));
        }
    }
    return out;
}
function decodeFrames(frames, penCount, ticks, stride) {
    const samples = Math.floor(ticks / stride) + 1;
    const lastTick = (samples - 1) * stride;
    const out = [];
    for(let i = 0; i < penCount; i++){
        const tr = new Float32Array((ticks + 1) * 3);
        for(let s = 0; s < samples; s++){
            const o = (s * penCount + i) * 3;
            const t = s * stride;
            tr[t * 3] = frames[o] ?? 0;
            tr[t * 3 + 1] = frames[o + 1] ?? 0;
            tr[t * 3 + 2] = frames[o + 2] ?? 0;
        }
        for(let t = 0; t <= ticks; t++){
            if (t % stride === 0) continue;
            const s0 = Math.min(Math.floor(t / stride) * stride, lastTick);
            const s1 = Math.min(s0 + stride, lastTick);
            const f = s1 > s0 ? (t - s0) / (s1 - s0) : 0;
            for(let k = 0; k < 3; k++){
                tr[t * 3 + k] = tr[s0 * 3 + k] + (tr[s1 * 3 + k] - tr[s0 * 3 + k]) * f;
            }
        }
        out.push(tr);
    }
    return out;
}
function distanceToPen(p, spec, x, y) {
    const half = spec.stats.length / 2;
    const ax = Math.cos(p.angle);
    const ay = Math.sin(p.angle);
    const t = Math.max(-half, Math.min(half, (x - p.x) * ax + (y - p.y) * ay));
    const cx = p.x + ax * t;
    const cy = p.y + ay * t;
    return Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
}
function grabParam(p, spec, x, y) {
    const half = spec.stats.length / 2;
    const t = ((x - p.x) * Math.cos(p.angle) + (y - p.y) * Math.sin(p.angle)) / half;
    return Math.max(-1, Math.min(1, t));
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/shared/rules.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "AI_PARAMS",
    ()=>AI_PARAMS,
    "advanceTurn",
    ()=>advanceTurn,
    "aliveSeats",
    ()=>aliveSeats,
    "applySimToState",
    ()=>applySimToState,
    "chooseAiFlick",
    ()=>chooseAiFlick,
    "computeWinner",
    ()=>computeWinner,
    "createChallengeState",
    ()=>createChallengeState,
    "createInitialState",
    ()=>createInitialState,
    "edgeDanger",
    ()=>edgeDanger,
    "isMatchOver",
    ()=>isMatchOver,
    "mulberry32",
    ()=>mulberry32,
    "nextSeat",
    ()=>nextSeat,
    "pensLeft",
    ()=>pensLeft,
    "validateFlick",
    ()=>validateFlick
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/shared/pens.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/shared/physics.ts [app-client] (ecmascript)");
;
;
function mulberry32(seed) {
    let a = seed >>> 0;
    return ()=>{
        a = a + 0x6d2b79f5 >>> 0;
        let t = a;
        t = Math.imul(t ^ t >>> 15, t | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
function createInitialState(config, pens = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PENS"]) {
    const rng = mulberry32(config.seed);
    const desk = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["DESKS"][config.deskId] ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$pens$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["DESKS"].oak;
    const seatCount = config.seats.length;
    const out = [];
    config.seats.forEach((seat, si)=>{
        const n = seat.penIds.length;
        seat.penIds.forEach((penId, pi)=>{
            const spec = pens[penId];
            const len = spec ? spec.stats.length : 150;
            const step = Math.min(190, len + 34, (desk.height - 160) / Math.max(1, n));
            const offset = (pi - (n - 1) / 2) * step;
            let x;
            let y;
            let angle;
            if (seatCount <= 2 || si < 2) {
                // Left / right sides, pens standing vertically.
                const side = si === 0 ? -1 : 1;
                x = side * (desk.width / 2 - 165);
                y = offset;
                angle = Math.PI / 2;
            } else {
                // Third and fourth seats take the top and bottom edges.
                const side = si === 2 ? -1 : 1;
                x = offset * 0.85;
                y = side * (desk.height / 2 - 120);
                angle = 0;
            }
            x += (rng() - 0.5) * 26;
            y += (rng() - 0.5) * 26;
            angle += (rng() - 0.5) * 0.5;
            out.push({
                id: `${seat.seat}-${pi}`,
                seat: seat.seat,
                penId,
                x,
                y,
                angle,
                alive: true
            });
        });
    });
    return {
        pens: out,
        turn: config.firstSeat,
        turnNumber: 1,
        winner: null
    };
}
function createChallengeState(def, myPens, theirPens, firstSeat = 0) {
    const out = [];
    myPens.forEach((penId, i)=>{
        const pl = def.setup?.mine[i];
        out.push({
            id: `0-${i}`,
            seat: 0,
            penId,
            x: pl ? pl.x : -300 + i * 60,
            y: pl ? pl.y : -100 + i * 100,
            angle: pl ? pl.angle : 0,
            alive: true
        });
    });
    theirPens.forEach((penId, i)=>{
        const pl = def.setup?.theirs[i];
        out.push({
            id: `1-${i}`,
            seat: 1,
            penId,
            x: pl ? pl.x : 300,
            y: pl ? pl.y : -100 + i * 100,
            angle: pl ? pl.angle : Math.PI / 2,
            alive: true
        });
    });
    return {
        pens: out,
        turn: firstSeat,
        turnNumber: 1,
        winner: null
    };
}
function aliveSeats(state) {
    const seen = new Set();
    for (const p of state.pens)if (p.alive) seen.add(p.seat);
    return [
        ...seen
    ].sort((a, b)=>a - b);
}
function pensLeft(state, seat) {
    let n = 0;
    for (const p of state.pens)if (p.alive && p.seat === seat) n++;
    return n;
}
function nextSeat(state, from) {
    const alive = aliveSeats(state);
    if (alive.length === 0) return from;
    for (const s of alive)if (s > from) return s;
    return alive[0];
}
function computeWinner(state) {
    const alive = aliveSeats(state);
    return alive.length === 1 ? alive[0] : null;
}
function isMatchOver(state) {
    return aliveSeats(state).length <= 1;
}
function applySimToState(state, sim) {
    const next = {
        pens: sim.final.map((p)=>({
                ...p
            })),
        turn: state.turn,
        turnNumber: state.turnNumber + 1,
        winner: null
    };
    if (isMatchOver(next)) {
        next.winner = computeWinner(next);
        next.turn = state.turn;
    } else {
        next.turn = nextSeat(next, state.turn);
    }
    return next;
}
function advanceTurn(state) {
    return {
        pens: state.pens.map((p)=>({
                ...p
            })),
        turn: nextSeat(state, state.turn),
        turnNumber: state.turnNumber + 1,
        winner: null
    };
}
function validateFlick(state, seat, flick) {
    if (!flick || typeof flick !== "object") return "Malformed flick";
    const pen = state.pens.find((p)=>p.id === flick.penId);
    if (!pen) return "Unknown pen";
    if (!pen.alive) return "That pen is already off the desk";
    if (pen.seat !== seat) return "That pen does not belong to you";
    if (typeof flick.power !== "number" || !Number.isFinite(flick.power)) return "Invalid flick strength";
    if (flick.power < __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["MIN_POWER"] || flick.power > 1) return "Flick strength out of range";
    if (typeof flick.angle !== "number" || !Number.isFinite(flick.angle)) return "Invalid flick direction";
    if (typeof flick.grabT !== "number" || !Number.isFinite(flick.grabT) || flick.grabT < -1 || flick.grabT > 1) {
        return "Invalid grab position";
    }
    return null;
}
function edgeDanger(p, desk) {
    const hw = desk.width / 2;
    const hh = desk.height / 2;
    let d = Infinity;
    if (!desk.rails.left) d = Math.min(d, p.x + hw);
    if (!desk.rails.right) d = Math.min(d, hw - p.x);
    if (!desk.rails.top) d = Math.min(d, p.y + hh);
    if (!desk.rails.bottom) d = Math.min(d, hh - p.y);
    if (!Number.isFinite(d)) return 0;
    const k = Math.max(0, Math.min(1, 1 - d / 380));
    return k * k;
}
function evaluateShot(before, after, seat, desk) {
    let score = 0;
    let myAlive = 0;
    let oppAlive = 0;
    for (const p of after){
        if (!p.alive) {
            score += p.seat === seat ? -1400 : 1000;
            continue;
        }
        const danger = edgeDanger(p, desk);
        if (p.seat === seat) {
            myAlive++;
            score -= danger * 110;
        } else {
            oppAlive++;
            score += danger * 80;
        }
    }
    if (oppAlive === 0 && myAlive > 0) score += 6000;
    if (myAlive === 0) score -= 6000;
    let moved = 0;
    for(let i = 0; i < after.length; i++){
        const a = before.pens[i];
        const b = after[i];
        if (a && b && a.alive && b.alive) moved += Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
    }
    return score + Math.min(moved, 400) * 0.02;
}
function nearestOpenEdge(p, desk) {
    const hw = desk.width / 2;
    const hh = desk.height / 2;
    let best = {
        x: p.x,
        y: p.y
    };
    let bestD = Infinity;
    const consider = (x, y)=>{
        const d = Math.sqrt((x - p.x) ** 2 + (y - p.y) ** 2);
        if (d < bestD) {
            bestD = d;
            best = {
                x,
                y
            };
        }
    };
    if (!desk.rails.left) consider(-hw, p.y);
    if (!desk.rails.right) consider(hw, p.y);
    if (!desk.rails.top) consider(p.x, -hh);
    if (!desk.rails.bottom) consider(p.x, hh);
    return best;
}
const AI_PARAMS = {
    easy: {
        candidates: 9,
        noise: 2200,
        budgetMs: 120,
        blunderChance: 0.25,
        simTicks: __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TICK_HZ"] * 2
    },
    medium: {
        candidates: 30,
        noise: 380,
        budgetMs: 320,
        blunderChance: 0.04,
        simTicks: __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TICK_HZ"] * 3
    },
    hard: {
        candidates: 90,
        noise: 45,
        budgetMs: 800,
        blunderChance: 0,
        simTicks: __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TICK_HZ"] * 4
    }
};
function buildCandidates(state, seat, difficulty, desk, pens, rng) {
    const mine = state.pens.filter((p)=>p.alive && p.seat === seat);
    const theirs = state.pens.filter((p)=>p.alive && p.seat !== seat);
    const out = [];
    if (!mine.length || !theirs.length) return out;
    const clampT = (t)=>Math.max(-0.95, Math.min(0.95, t));
    const push = (src, aimX, aimY, power, grabT, jitter)=>{
        const angle = Math.atan2(aimY - src.y, aimX - src.x) + jitter;
        out.push({
            penId: src.id,
            grabT: clampT(grabT),
            angle,
            power: Math.max(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["MIN_POWER"], Math.min(1, power))
        });
    };
    if (difficulty === "easy") {
        for(let i = 0; i < AI_PARAMS.easy.candidates; i++){
            const src = mine[Math.floor(rng() * mine.length)];
            const tgt = theirs[Math.floor(rng() * theirs.length)];
            push(src, tgt.x, tgt.y, 0.4 + rng() * 0.6, (rng() - 0.5) * 1.8, (rng() - 0.5) * 1.3);
        }
        return out;
    }
    const grabs = difficulty === "hard" ? [
        -0.7,
        0,
        0.7
    ] : [
        (rng() - 0.5) * 0.8,
        0
    ];
    const powers = difficulty === "hard" ? [
        0.55,
        0.8,
        1
    ] : [
        0.65,
        0.95
    ];
    for (const src of mine){
        const srcSpec = pens[src.penId];
        for (const tgt of theirs){
            const tgtSpec = pens[tgt.penId];
            const edge = nearestOpenEdge(tgt, desk);
            const ex = edge.x - tgt.x;
            const ey = edge.y - tgt.y;
            const el = Math.sqrt(ex * ex + ey * ey) || 1;
            // Aim so the contact point sits on the side of the target that will
            // drive it towards its closest open edge.
            const off = ((tgtSpec?.stats.width ?? 14) + (srcSpec?.stats.width ?? 14)) / 2;
            const aims = difficulty === "hard" ? [
                [
                    tgt.x,
                    tgt.y
                ],
                [
                    tgt.x - ex / el * off,
                    tgt.y - ey / el * off
                ],
                [
                    tgt.x - ex / el * off * 2.2,
                    tgt.y - ey / el * off * 2.2
                ]
            ] : [
                [
                    tgt.x,
                    tgt.y
                ]
            ];
            for (const aim of aims){
                for (const power of powers){
                    for (const grabT of grabs){
                        push(src, aim[0], aim[1], power, grabT, 0);
                    }
                }
            }
        }
    }
    // A few exploratory shots so the AI is not fully predictable.
    const extra = difficulty === "hard" ? 10 : 6;
    for(let i = 0; i < extra; i++){
        const src = mine[Math.floor(rng() * mine.length)];
        const tgt = theirs[Math.floor(rng() * theirs.length)];
        push(src, tgt.x, tgt.y, 0.5 + rng() * 0.5, (rng() - 0.5) * 1.6, (rng() - 0.5) * 0.5);
    }
    // Shuffle so the time budget samples the whole space.
    for(let i = out.length - 1; i > 0; i--){
        const j = Math.floor(rng() * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
    }
    return out.slice(0, AI_PARAMS[difficulty].candidates);
}
function chooseAiFlick(state, seat, difficulty, desk, pens, rng) {
    const mine = state.pens.filter((p)=>p.alive && p.seat === seat);
    const theirs = state.pens.filter((p)=>p.alive && p.seat !== seat);
    if (!mine.length) return null;
    if (!theirs.length) {
        return {
            penId: mine[0].id,
            grabT: 0,
            angle: rng() * Math.PI * 2,
            power: 0.3
        };
    }
    const params = AI_PARAMS[difficulty];
    const candidates = buildCandidates(state, seat, difficulty, desk, pens, rng);
    if (!candidates.length) return null;
    if (rng() < params.blunderChance) {
        const src = mine[Math.floor(rng() * mine.length)];
        const tgt = theirs[Math.floor(rng() * theirs.length)];
        return {
            penId: src.id,
            grabT: (rng() - 0.5) * 1.6,
            angle: Math.atan2(tgt.y - src.y, tgt.x - src.x) + (rng() - 0.5) * 1.6,
            power: 0.35 + rng() * 0.65
        };
    }
    const start = Date.now();
    let best = candidates[0];
    let bestScore = -Infinity;
    for (const c of candidates){
        if (Date.now() - start > params.budgetMs) break;
        const sim = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$shared$2f$physics$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["simulateTurn"])(state, c, desk, pens, {
            record: false,
            maxTicks: params.simTicks
        });
        const score = evaluateShot(state, sim.final, seat, desk) + (rng() - 0.5) * params.noise;
        if (score > bestScore) {
            bestScore = score;
            best = c;
        }
    }
    return best;
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
]);

//# sourceMappingURL=src_0qaftveybawl0._.js.map