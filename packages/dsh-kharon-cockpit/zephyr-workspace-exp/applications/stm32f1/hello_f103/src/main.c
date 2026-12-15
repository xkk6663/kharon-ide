/*
 * SPDX-License-Identifier: Apache-2.0
 *
 * Kharon 示例（STM32F103 Blue Pill）：每秒一行心跳。
 * 闭环判据见 kharon-manifest/products/kharon/hello_f103.yaml 的 monitor.close_on。
 */

#include <zephyr/kernel.h>

int main(void)
{
	unsigned int sec = 0;

	printk("=== kharon example: hello_f103 ===\n");

	while (1) {
		k_sleep(K_SECONDS(1));
		sec++;
		printk("t=%3u s hello_f103 alive\n", sec);
	}

	return 0;
}
