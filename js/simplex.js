// Small dense two-phase simplex solver.
// Solves:  minimize c.x  subject to  A x >= b,  x >= 0
// Upper bounds are passed in as extra rows (-x_j >= -u_j).
// Good for a few hundred rows/columns, which is all Satisfactory needs.

const EPS = 1e-9;

export function solveLP(c, A, b, opts = {}) {
  const maxIter = opts.maxIter ?? 50000;
  const perturb = opts.perturb ?? 1e-7;
  const m = A.length;
  const n = c.length;

  // Column layout: [x (n)] [slack (m)] [artificial (k)] | rhs
  const artRows = [];
  for (let i = 0; i < m; i++) if (b[i] > EPS) artRows.push(i);
  const k = artRows.length;
  const cols = n + m + k;
  const T = new Array(m);
  const basis = new Array(m);

  let a = 0;
  for (let i = 0; i < m; i++) {
    const row = new Float64Array(cols + 1);
    if (b[i] > EPS) {
      // A x - s + art = b
      for (let j = 0; j < n; j++) row[j] = A[i][j];
      row[n + i] = -1;
      row[n + m + a] = 1;
      row[cols] = b[i];
      basis[i] = n + m + a;
      a++;
    } else {
      // -A x + s = -b  (rhs >= 0). A tiny deterministic perturbation of the
      // right-hand side breaks the heavy degeneracy of "net >= 0" item rows,
      // which otherwise makes the simplex cycle.
      for (let j = 0; j < n; j++) row[j] = -A[i][j];
      row[n + i] = 1;
      row[cols] = -b[i] + perturb * (1 + ((i * 7919) % 97) / 97);
      basis[i] = n + i;
    }
    T[i] = row;
  }

  let iterations = 0;

  function runPhase(cost, allowed) {
    // Reduced cost row: z_j = cost_j - sum_i cost_basis_i * T_ij
    const z = new Float64Array(cols + 1);
    for (let j = 0; j <= cols; j++) z[j] = j < cols ? cost[j] : 0;
    for (let i = 0; i < m; i++) {
      const cb = cost[basis[i]];
      if (cb !== 0) {
        const row = T[i];
        for (let j = 0; j <= cols; j++) z[j] -= cb * row[j];
      }
    }
    let degenerate = 0;
    while (true) {
      if (++iterations > maxIter) return "iteration_limit";
      const bland = degenerate > 50;
      // Entering column
      let enter = -1;
      let best = -1e-7;
      for (let j = 0; j < cols; j++) {
        if (!allowed(j)) continue;
        if (z[j] < best) {
          if (bland) { enter = j; break; }
          best = z[j];
          enter = j;
        }
      }
      if (enter < 0) return "optimal";
      // Harris two-pass ratio test: among rows within tolerance of the
      // minimum ratio, pivot on the largest element (numerically stable).
      const PIV = 1e-8;
      let bound = Infinity;
      for (let i = 0; i < m; i++) {
        const v = T[i][enter];
        if (v > PIV) {
          const r = (Math.max(T[i][cols], 0) + 1e-9) / v;
          if (r < bound) bound = r;
        }
      }
      let leave = -1;
      let bestPiv = 0;
      let minRatio = Infinity;
      for (let i = 0; i < m; i++) {
        const v = T[i][enter];
        if (v > PIV) {
          const r = Math.max(T[i][cols], 0) / v;
          if (r <= bound && (v > bestPiv || (bland && v === bestPiv && basis[i] < basis[leave]))) {
            bestPiv = v;
            leave = i;
            minRatio = r;
          }
        }
      }
      if (leave < 0) return "unbounded";
      degenerate = minRatio < EPS ? degenerate + 1 : 0;
      pivot(leave, enter, z);
    }
  }

  function pivot(r, e, z) {
    const prow = T[r];
    const pv = prow[e];
    for (let j = 0; j <= cols; j++) prow[j] /= pv;
    for (let i = 0; i < m; i++) {
      if (i === r) continue;
      const row = T[i];
      const f = row[e];
      if (Math.abs(f) > 1e-14) for (let j = 0; j <= cols; j++) row[j] -= f * prow[j];
    }
    if (z) {
      const f = z[e];
      if (Math.abs(f) > 1e-14) for (let j = 0; j <= cols; j++) z[j] -= f * prow[j];
    }
    basis[r] = e;
  }

  // Phase 1
  if (k > 0) {
    const c1 = new Float64Array(cols);
    for (let j = n + m; j < cols; j++) c1[j] = 1;
    const st = runPhase(c1, () => true);
    if (st === "iteration_limit") return { status: st };
    let infeas = 0;
    for (let i = 0; i < m; i++) if (basis[i] >= n + m) infeas += T[i][cols];
    if (infeas > 1e-6) return { status: "infeasible" };
    // Drive remaining (zero-valued) artificials out of the basis.
    for (let i = 0; i < m; i++) {
      if (basis[i] < n + m) continue;
      for (let j = 0; j < n + m; j++) {
        if (Math.abs(T[i][j]) > 1e-7) { pivot(i, j, null); break; }
      }
    }
  }

  // Phase 2
  const c2 = new Float64Array(cols);
  for (let j = 0; j < n; j++) c2[j] = c[j];
  const st = runPhase(c2, (j) => j < n + m);
  if (st !== "optimal") return { status: st };

  const x = new Float64Array(n);
  for (let i = 0; i < m; i++) if (basis[i] < n) x[basis[i]] = T[i][cols];
  let obj = 0;
  for (let j = 0; j < n; j++) obj += c[j] * x[j];
  return { status: "optimal", x, objective: obj, iterations };
}
