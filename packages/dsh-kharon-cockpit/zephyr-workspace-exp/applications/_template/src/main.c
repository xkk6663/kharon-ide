/*
 * SPDX-License-Identifier: Apache-2.0
 *
 * 新建工程的最小骨架：只依赖 printk，不引用任何板级设备树节点。
 * 板上的 LED / 按键 / 传感器各板不同，需要时再在 boards/<target>.overlay 里加。
 */

#include <zephyr/kernel.h>

int main(void)
{
	printk("=== template 启动 ===\n");

	while (1) {
		k_sleep(K_SECONDS(1));
	}

	return 0;
}
