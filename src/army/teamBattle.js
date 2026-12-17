import { SquadBot } from './squadBot.js';

/** Offline 2v2 combat loop: one player, one ally bot, two rival bots. */
export class TeamBattle {
  constructor(scene, { player, arrows, arena, camera, fx, audio, onUnitHit, onFinish } = {}) {
    this.scene = scene;
    this.player = player;
    this.arrows = arrows;
    this.arena = arena;
    this.camera = camera;
    this.fx = fx;
    this.audio = audio;
    this.onFinish = onFinish;
    this.elapsed = 0;
    this.finished = false;
    this.playerUnit = {
      id: 'player', kind: 'player', teamId: 'blue', position: player.pos,
      centerY: 1.15, radius: 0.55, alive: true,
    };
    this.units = [this.playerUnit];
    const addBot = (id, team, position) => {
      const bot = new SquadBot(scene, {
        id, team, position, targetUnits: this.units, arrows, arena, camera,
        onDeath: () => this._checkWinner(),
      });
      this.units.push(bot);
      return bot;
    };
    this.ally = addBot(1, 'blue', [-4.5, 0, 9.5]);
    this.rivals = [
      addBot(2, 'red', [-5.0, 0, -14.5]),
      addBot(3, 'red', [6.0, 0, -13.0]),
    ];
    arrows.units = this.units;
    arrows.onUnitHit = onUnitHit ?? ((unit, arrow) => this.damage(unit, arrow.damage, arrow));
    arrows.onTargetHit = () => {};
  }

  get aliveBlue() { return this.units.filter((unit) => unit.teamId === 'blue' && unit.alive).length; }
  get aliveRed() { return this.units.filter((unit) => unit.teamId === 'red' && unit.alive).length; }

  damage(unit, amount, arrow) {
    if (!unit?.alive || unit.kind === 'player') return;
    unit.takeDamage(amount, arrow);
    if (arrow?.pos) this.fx?.impact('armor', arrow.pos.clone(), arrow, { scale: arrow.astra ? 1.2 : 0.8 });
    this.audio?.sfx?.('hitArmor');
    this._checkWinner();
  }

  update(dt) {
    if (this.finished) return;
    this.elapsed += dt;
    this.playerUnit.alive = !this.player.dead;
    for (const bot of [this.ally, ...this.rivals]) bot.update(dt, this.elapsed);
    this._checkWinner();
  }

  _checkWinner() {
    if (this.finished) return;
    if (this.aliveRed === 0) this._finish('blue');
    else if (this.aliveBlue === 0) this._finish('red');
  }

  _finish(winner) {
    if (this.finished) return;
    this.finished = true;
    this.onFinish?.(winner, { blue: this.aliveBlue, red: this.aliveRed });
  }

  dispose() {
    this.arrows.units = null;
    this.arrows.onUnitHit = () => {};
    for (const unit of this.units) {
      if (unit.kind === 'player') continue;
      this.scene.remove(unit.root);
    }
    this.units.length = 0;
  }
}
