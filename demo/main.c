#include <reg51.h>

#define LED_PORT P1

/* Software delay using nested loops.
   Approximate delay = ms * 1ms at 12MHz crystal. */
void delay_ms(unsigned int ms)
{
    unsigned int i, j;
    for (i = 0; i < ms; i++) {
        for (j = 0; j < 120; j++) {
            /* ~1ms per iteration at 12MHz */
        }
    }
}

void main(void)
{
    unsigned char led_pattern;

    while (1) {
        led_pattern = 0x01;       /* Start with P1.0 lit (active-low: 0 = on) */

        while (led_pattern != 0x00) {
            LED_PORT = ~led_pattern;  /* Invert for active-low LEDs: 0=on, 1=off */
            delay_ms(200);
            led_pattern <<= 1;        /* Shift left to next LED */
        }
    }
}
