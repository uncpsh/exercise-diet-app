import programJson from './program.json';
import { parseProgram } from '../schema/validateProgram';
import type { Program } from '../schema/program';

/** 内置计划，启动时校验一次；不合法直接报错，不带病运行 */
export const bundledProgram = parseProgram(programJson);

/**
 * 当前生效的计划。默认是内置计划；设置里导入新计划后，main.tsx 会在渲染界面前调用 setActiveProgram。
 * 各处都用 `program.xxx` 现读（ES module 的 live binding），不要解构缓存。
 */
export let program: Program = bundledProgram;

export function setActiveProgram(p: Program): void {
  program = p;
}
