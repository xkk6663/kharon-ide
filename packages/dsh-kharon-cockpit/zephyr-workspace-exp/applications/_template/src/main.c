/*
 * _template — 新建工程的最小骨架
 *
 * 设计原则（Zephyr 哲学）：
 *   1. APP 只依赖 Zephyr 公共 API，不直接碰板级引脚/寄存器；
 *   2. 板级真相（LED、按键、console、存储）全部由 kharon-boards 提供；
 *   3. 需要 APP 专属外设时，才在 boards/<target>.overlay 里加节点；
 *   4. 构建入口只有 kharon run，不再复制 CMakePresets.json。
 *
 * 打印约定：先一行启动横幅，再每秒一行 `[tick] uptime=N ms`。
 * 那一行就是 `monitor.close_on` 的判据 —— 只有主循环真的在跑才会出现。
 */

#include <zephyr/kernel.h>
#include <zephyr/sys/printk.h>

int main(void)
{
	printk("\n=== template 启动 ===\n");
	printk("board: %s\n", CONFIG_BOARD_TARGET);

	while (1) {
		printk("[tick] uptime=%u ms\n", k_uptime_get_32());
		k_msleep(1000);
	}

	return 0;
}
