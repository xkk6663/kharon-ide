/*
 * SPDX-License-Identifier: Apache-2.0
 *
 * Kharon 示例：每秒一行心跳，用来验证「编译 → 烧录 → 串口闭环」这条链。
 *
 * 为什么只依赖 printk：示例要能在任何板上跑通，不引用板级设备树节点
 * （LED / 按键 / 传感器各板不同）。设备相关的实验再在 boards/ 里加 overlay。
 *
 * 闭环判据写在 kharon-manifest/products/kharon/hello_nrf52840.yaml 的
 * monitor.close_on 里：`t=  1 s hello_nrf52840 alive` 这种行出现 = 主循环在跑。
 */

#include <zephyr/kernel.h>

int main(void)
{
	unsigned int sec = 0;

	printk("=== kharon example: hello_nrf52840 ===\n");

	while (1) {
		k_sleep(K_SECONDS(1));
		sec++;
		printk("t=%3u s hello_nrf52840 alive\n", sec);
	}

	return 0;
}
