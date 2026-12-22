export function evaluate3Digit(guess, secret) {
  let exact = 0;
  const gRem = [];
  const sRem = [];
  for (let i = 0; i < 3; i++) {
    if (guess[i] === secret[i]) {
      exact += 1;
    } else {
      gRem.push(guess[i]);
      sRem.push(secret[i]);
    }
  }
  let present = 0;
  const counts = {};
  for (const ch of sRem) counts[ch] = (counts[ch] || 0) + 1;
  for (const ch of gRem) {
    if (counts[ch] > 0) {
      present += 1;
      counts[ch] -= 1;
    }
  }
  return { exact, present };
}

export function describe3DigitClue(exact, present) {
  if (exact === 0 && present === 0) return 'Nothing is correct';
  if (exact === 1 && present === 0) return 'One number is correct and well placed';
  if (exact === 0 && present === 1) return 'One number is correct but wrongly placed';
  if (exact === 0 && present === 2) return 'Two numbers are correct but wrongly placed';
  if (exact === 0 && present === 3) return 'All three numbers are correct but wrongly placed';
  if (exact === 1 && present === 1) return 'Two numbers are correct: one well placed, one wrongly placed';
  if (exact === 2 && present === 0) return 'Two numbers are correct and well placed';
  return `${exact} well placed, ${present} wrongly placed`;
}

function random3DigitCode(uniqueDigits = true) {
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  if (!uniqueDigits) {
    return `${digits[Math.floor(Math.random() * 10)]}${digits[Math.floor(Math.random() * 10)]}${digits[Math.floor(Math.random() * 10)]}`;
  }
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  return digits.slice(0, 3).join('');
}

export function generateThreeDigitPuzzle(forcedSecret = null) {
  const secret = forcedSecret && /^\d{3}$/.test(forcedSecret) ? forcedSecret : random3DigitCode(true);

  const allCodes = [];
  for (let n = 0; n < 1000; n++) {
    allCodes.push(String(n).padStart(3, '0'));
  }

  for (let attempt = 0; attempt < 40; attempt++) {
    const candidates = [];
    const seen = new Set([secret]);
    while (candidates.length < 28) {
      const c = random3DigitCode(true);
      if (!seen.has(c)) {
        seen.add(c);
        const { exact, present } = evaluate3Digit(c, secret);
        candidates.push({ code: c, exact, present, text: describe3DigitClue(exact, present) });
      }
    }

    // Prefer diverse clue types like the classic reel puzzle
    const picked = [];
    const wanted = [
      (x) => x.exact === 1 && x.present === 0,
      (x) => x.exact === 0 && x.present === 1,
      (x) => x.exact === 0 && x.present === 2,
      (x) => x.exact === 0 && x.present === 0,
      (x) => (x.exact === 0 && x.present === 1) || (x.exact === 1 && x.present === 1)
    ];

    for (const pred of wanted) {
      const found = candidates.find((c) => !picked.includes(c) && pred(c));
      if (found) picked.push(found);
    }
    for (const c of candidates) {
      if (picked.length >= 5) break;
      if (!picked.includes(c)) picked.push(c);
    }

    let solutions = allCodes.filter((cand) =>
      picked.every((cl) => {
        const ev = evaluate3Digit(cl.code, cand);
        return ev.exact === cl.exact && ev.present === cl.present;
      })
    );

    if (solutions.length === 1 && solutions[0] === secret) {
      return {
        answer: secret,
        clues: picked.map(({ code, text }) => ({ code, text }))
      };
    }

    // Greedy refinement: swap last clue with one that narrows to unique secret
    for (const c of candidates) {
      if (picked.includes(c)) continue;
      const testSet = [...picked.slice(0, 4), c];
      const nextSol = allCodes.filter((cand) =>
        testSet.every((cl) => {
          const ev = evaluate3Digit(cl.code, cand);
          return ev.exact === cl.exact && ev.present === cl.present;
        })
      );
      if (nextSol.length === 1 && nextSol[0] === secret) {
        return {
          answer: secret,
          clues: testSet.map(({ code, text }) => ({ code, text }))
        };
      }
    }
  }

  // Guaranteed fallback if forcedSecret has repeated digits that resisted random draw
  return {
    answer: '042',
    clues: [
      { code: '682', text: 'One number is correct and well placed' },
      { code: '614', text: 'One number is correct but wrongly placed' },
      { code: '206', text: 'Two numbers are correct but wrongly placed' },
      { code: '738', text: 'Nothing is correct' },
      { code: '780', text: 'One number is correct but wrongly placed' }
    ]
  };
}
