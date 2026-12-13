<template>
  <svg class="flight-landscape" viewBox="0 0 1000 210" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="ridge" x2="0" y2="1">
        <stop stop-color="currentColor" stop-opacity=".8"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="paper" x2=".9" y2="1">
        <stop stop-color="#91c4ff"/><stop offset=".55" stop-color="#608cff"/><stop offset="1" stop-color="#4156eb"/>
      </linearGradient>
      <path id="fir" d="M0 0 -4 10 -2 9 -6 17 -3 16 -8 24 -1 22 -1 26 1 26 1 22 8 24 3 16 6 17 2 9 4 10Z"/>
    </defs>
    <circle cx="785" cy="79" r="51" fill="var(--sun)" opacity=".23"/>
    <circle cx="785" cy="79" r="38" fill="var(--sun)"/>
    <path fill="var(--cloud)" d="M650 75q2-10 17-10 9-18 30-7 11-24 42-11 12 5 14 16 29-1 42 12Zm-490-1q11-14 30-11 19-27 40 1 18-2 26 10ZM844 37q4-8 18-7 16-20 39 1 10-3 22 6Z"/>
    <path fill="var(--distant)" d="M0 156 100 126 153 133 235 108 287 121 347 109 380 121 477 93 494 99 524 89 553 99 619 66 661 95 688 81 713 90 736 80 774 92 832 61 864 78 902 66 1000 89V210H0Z"/>
    <path fill="var(--peak)" d="m325 155 84-53 51 23 80-35 66 29 60-31 22 8 43-24 43 41 44-21 54-45 22 14 11-5 65 48 30-10v116H325Z"/>
    <path fill="var(--snow)" d="m818 92 54-45 22 14 11-5 37 27-39-16-12 8-16-11-10 16-4-7Zm-134 7 47-27 26 25-23-12-8 7-9-4Z"/>
    <path fill="var(--near)" d="M0 168q100-20 190-12l120-22 77 8 100-30 113 31 84-31 44-6 74 17 79-37 50 8 69-36v152H0Z"/>
    <path d="m480 173 139-37 83 17 108-23 105-26 85-18v124H480Z" fill="url(#ridge)"/>
    <g fill="currentColor">
      <use v-for="tree in trees" :key="tree[0]" href="#fir" :transform="'translate(' + tree[0] + ' ' + tree[1] + ') scale(' + tree[2] + ')'"/>
    </g>
    <path d="M48 115C133 108 154 33 258 47S364 131 394 91C417 59 356 63 375 90S463 98 522 60" stroke="var(--trail)" stroke-width="2" stroke-linecap="round" stroke-dasharray="5 8"/>
    <g transform="translate(506 16) rotate(4 53 38)">
      <path fill="#2845bc" d="m35 47 10 28L97 3Z"/>
      <path fill="#809eff" d="m45 75 6-21 16 5Z"/>
      <path fill="url(#paper)" d="M2 36Q0 35 3 34L99 1Q103 0 102 4L82 74Q81 77 78 75L50 54 90 12 35 47Z"/>
      <path fill="#bcdcff" d="M2 36 99 1 35 47Z"/>
      <path fill="#5267ed" d="M50 54 90 12 64 64Z"/>
    </g>
    <path stroke="var(--trail)" stroke-linecap="round" stroke-width="1.6" d="M305 17v10m-5-5h10m329 8v8m-4-4h8m-194 4v6m-3-3h6"/>
  </svg>
</template>

<script setup>
const trees = [[819,124,.65],[828,126,.48],[855,112,.99],[864,115,.62],[893,98,1.15],[908,104,.75],[926,78,1.72],[938,95,1],[947,90,1.3],[959,96,.82],[971,66,1.82],[988,52,2.3],[1000,72,1.45]];
</script>
