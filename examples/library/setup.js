#!/usr/bin/env node
'use strict';
// 初始化示例：把 repos/ 下的三个目录变成 git 仓并提交，记下基线，然后构建、自检、冒烟。
// 用法：node examples/library/setup.js [目录]（可以反复运行；目录默认是示例自身，也可以指定一份示例的副本）
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const scripts = path.join(__dirname, '..', '..', 'scripts');
const target = path.resolve(process.argv[2] || __dirname);
const baseline = {};

for (const name of ['admin', 'app', 'api']) {
  const dir = path.join(target, 'repos', name);
  // 提交人和分支写死，示例在任何机器上初始化出来都一样
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=example', '-c', 'user.email=example@example.com', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  baseline[name] = git('rev-parse', 'HEAD').toString().trim();
}
fs.writeFileSync(path.join(target, 'map', 'baseline.json'), JSON.stringify(baseline, null, 2) + '\n');
console.log('示例仓库已初始化：' + Object.entries(baseline).map(([k, v]) => k + '=' + v.slice(0, 7)).join('  '));

for (const step of ['build.js', 'check.js', 'smoke.js']) execFileSync(process.execPath, [path.join(scripts, step), path.join(target, 'map')], { stdio: 'inherit' });
console.log(`打开 ${path.join(target, 'map', '功能地图.html')} 看效果。`);
