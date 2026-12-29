// packages/hub-client/src/db.ts
var le = "PersonalHub", de = "personal-hub", rt = {
	manifests: { keyPath: "appId" },
	events: { keyPath: ["appId", "id"] },
	backups: { keyPath: ["appId", "id"] }
}, j = Object.keys(rt);
function i(e) {
	return new Promise((t, n) => {
		if (typeof indexedDB > "u") {
			n(new DOMException("IndexedDB no está disponible", "InvalidStateError"));
			return;
		}
		let r = !1, i = setTimeout(() => {
			r = !0, n(new DOMException("La base compartida no respondió", "TimeoutError"));
		}, 8e3), a = e === void 0 ? indexedDB.open(le) : indexedDB.open(le, e);
		a.onupgradeneeded = () => {
			let e = a.result;
			for (let t of j) e.objectStoreNames.contains(t) || e.createObjectStore(t, { keyPath: rt[t].keyPath });
		}, a.onerror = () => {
			clearTimeout(i), r || n(a.error);
		}, a.onsuccess = () => {
			clearTimeout(i);
			let e = a.result;
			e.onversionchange = () => e.close(), r ? e.close() : t(e);
		};
	});
}
async function a() {
	for (let e = 0;; e++) {
		let t = await i();
		if (j.every((e) => t.objectStoreNames.contains(e))) return t;
		let n = t.version + 1;
		t.close();
		try {
			return await i(n);
		} catch (t) {
			if (t?.name !== "VersionError" || e >= 3) throw t;
		}
	}
}
var o = (e) => new Promise((t, n) => {
	e.onsuccess = () => t(e.result), e.onerror = () => n(e.error);
});
async function s(e, t) {
	let n = await a();
	try {
		let r = n.transaction(j, e), i = new Promise((e, t) => {
			r.oncomplete = () => e(), r.onabort = () => t(r.error ?? new DOMException("Transacción cancelada", "AbortError"));
		}), a;
		i.catch(() => void 0);
		try {
			a = await t(Object.fromEntries(j.map((e) => [e, r.objectStore(e)])));
		} catch (e) {
			try {
				r.abort();
			} catch {}
			throw e;
		}
		return await i, a;
	} finally {
		n.close();
	}
}
function c(e) {
	if (typeof BroadcastChannel < "u") try {
		let t = new BroadcastChannel(de);
		t.postMessage(e), t.close();
	} catch {}
}
// node_modules/zod/v4/core/util.js
function l(e, t) {
	return typeof t == "bigint" ? t.toString() : t;
}
var u = class {
	constructor(e) {
		this._getter = e, this._value = void 0;
	}
	get value() {
		let e = this._getter;
		return e !== void 0 && (this._value = e(), this._getter = void 0), this._value;
	}
};
function d(e) {
	let t = +!!e.startsWith("^"), n = e.endsWith("$") ? e.length - 1 : e.length;
	return e.slice(t, n);
}
function f(e, t, n) {
	Object.defineProperty(e, t, {
		value: n,
		writable: !0,
		enumerable: !0,
		configurable: !0
	});
}
var p = "captureStackTrace" in Error ? Error.captureStackTrace : (...e) => {};
function m(e) {
	return typeof e == "object" && !!e && !Array.isArray(e);
}
function ee(e) {
	return e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function h(e) {
	let t = e;
	if (!t) return {};
	if (typeof t == "string") return { error: () => t };
	if (t?.message !== void 0) {
		if (t?.error !== void 0) throw Error("Cannot specify both `message` and `error` params");
		t.error = t.message;
	}
	return delete t.message, typeof t.error == "string" ? {
		...t,
		error: () => t.error
	} : t;
}
function g(e, t = 0) {
	if (e.aborted === !0) return !0;
	for (let n = t; n < e.issues.length; n++) if (e.issues[n]?.continue !== !0) return !0;
	return !1;
}
function te(e, t = 0) {
	if (e.aborted === !0) return !0;
	for (let n = t; n < e.issues.length; n++) if (e.issues[n]?.continue === !1) return !0;
	return !1;
}
function _(e, t) {
	return t.map((t) => {
		var n;
		return (n = t).path ?? (n.path = []), t.path.unshift(e), t;
	});
}
function v(e) {
	return typeof e == "string" ? e : e?.message;
}
function ne(e) {
	let t = [];
	for (let n of e ?? []) {
		let e = n._zod.def;
		if (!/_(length|size)$|_equals$/.test(e.check)) break;
		let r = e.maximum ?? e.length ?? e.size;
		r >= 0 && t.push([r, n]);
	}
	return t;
}
function y(e, t, n) {
	var r;
	for (let i = t; i < e.length; i++) (r = e[i]).schema ?? (r.schema = n);
}
function b(e, t, n) {
	var r;
	let i = e.inst?._zod?.traits;
	i?.has("$ZodType") && (i.has("$ZodCheck") ? (r = e).schema ?? (r.schema = e.inst) : e.schema = e.inst);
	let a = e.schema === e.inst ? void 0 : e.schema?._zod.def?.error, o = e.message ? e.message : v(e.inst?._zod.def?.error?.(e)) ?? v(a?.(e)) ?? v(t?.error?.(e)) ?? v(n.customError?.(e)) ?? v(n.localeError?.(e)) ?? "Invalid input", s = {};
	for (let t of Object.keys(e)) t !== "inst" && t !== "schema" && t !== "continue" && t !== "input" && t !== "__proto__" && (s[t] = e[t]);
	return s.path ?? (s.path = []), s.message = o, t?.reportInput && (s.input = e.input), s;
}
var re = /[\uD800-\uDBFF]/;
function ie(e) {
	let t = e.length;
	if (!re.test(e)) return t;
	let n = t;
	for (let r = 0; r < t - 1; r++) (e.charCodeAt(r) & 64512) == 55296 && (e.charCodeAt(r + 1) & 64512) == 56320 && (n--, r++);
	return n;
}
function ae(e) {
	return Array.isArray(e) ? "array" : typeof e == "string" ? "string" : "unknown";
}
function oe(...e) {
	let [t, n, r] = e;
	return typeof t == "string" ? {
		message: t,
		code: "custom",
		input: n,
		inst: r
	} : { ...t };
}
function x(e, t, n, r = !0) {
	return Object.defineProperty(e, t, {
		configurable: !0,
		writable: !0,
		enumerable: r,
		value: n
	}), n;
}
function se(e, t, n) {
	Object.defineProperty(e, t, {
		configurable: !0,
		get() {
			return this == null ? n : x(this, t, n.bind(this));
		},
		set(e) {
			x(this, t, e);
		}
	});
}
var S, C = !1, ce = {
	configurable: !0,
	get() {
		C = !0;
	}
};
function w(e, t, n) {
	let r = Object.getPrototypeOf(e._zod);
	t in r && S !== e._zod ? S = void 0 : (S = e._zod, Object.defineProperty(r, t, {
		configurable: !0,
		get() {
			Object.defineProperty(this, t, ce);
			let e = C;
			C = !1;
			try {
				let r = n(this);
				return C ? delete this[t] : Object.defineProperty(this, t, {
					configurable: !0,
					writable: !0,
					value: r
				}), C = C || e, r;
			} catch (n) {
				throw delete this[t], C = C || e, n;
			}
		},
		set(e) {
			Object.defineProperty(this, t, {
				configurable: !0,
				writable: !0,
				value: e
			});
		}
	}));
}
// node_modules/zod/v4/core/core.js
var e, T = {
	value: void 0,
	enumerable: !1
}, ue = "captureStackTrace" in Error ? Error : null;
/*@__NO_SIDE_EFFECTS__*/
function t(e, t, n, r) {
	function i(e) {
		this.def = e, this.constr = u, this.traits = /* @__PURE__ */ new Set();
	}
	i.prototype = {};
	let a = n, o = a && /* @__PURE__ */ new WeakSet();
	function s(n, r) {
		if (!n._zod) {
			T.value = new i(r);
			try {
				Object.defineProperty(n, "_zod", T);
			} finally {
				T.value = void 0;
			}
		} else if (n._zod.traits.has(e)) return;
		if (n._zod.traits.add(e), t(n, r), o) {
			let e = Object.getPrototypeOf(n), t = n._zod.constr.prototype, r = e;
			for (; r && r !== t;) r = Object.getPrototypeOf(r);
			let i = r ?? e;
			o.has(i) || (o.add(i), function(e, t) {
				for (let n in t) {
					let r = Object.getOwnPropertyDescriptor(t, n);
					r.get ? Object.defineProperty(e, n, {
						...r,
						enumerable: !1
					}) : se(e, n, r.value);
				}
			}(i, a));
		}
		let s = u.prototype;
		for (let e in s) Object.prototype.hasOwnProperty.call(s, e) && (e in n || (n[e] = s[e].bind(n)));
	}
	let c = r?.Parent ?? Object;
	class l extends c {}
	function u(e) {
		let t = r?.Parent ? function(e) {
			let t = ue;
			if (t) {
				let n = t.stackTraceLimit;
				if (typeof n == "number") {
					try {
						t.stackTraceLimit = 0;
					} catch {
						return ue = null, new e();
					}
					try {
						return new e();
					} finally {
						t.stackTraceLimit = n;
					}
				}
			}
			return new e();
		}(l) : this;
		s(t, e);
		let n = t._zod.deferred;
		if (n) {
			for (let e of n) e();
			t._zod.deferred = void 0;
		}
		let i = globalThis.__zod_globalConfig?.postProcessor;
		return i && i(t), t;
	}
	return Object.defineProperty(l, "name", { value: e }), Object.defineProperty(u, "init", { value: s }), Object.defineProperty(u, Symbol.hasInstance, { value: (t) => r?.Parent && t instanceof r.Parent ? !0 : t?._zod?.traits?.has(e) }), Object.defineProperty(u, "name", { value: e }), u;
}
var E = class extends Error {
	constructor() {
		super("Encountered Promise during synchronous parse. Use .parseAsync() instead.");
	}
};
(e = globalThis).__zod_globalConfig ?? (e.__zod_globalConfig = {});
var D = globalThis.__zod_globalConfig;
function O(e) {
	return e && Object.assign(D, e), D;
}
var et = {
	get: 
	// node_modules/zod/v4/core/errors.js
	function() {
		let e = this._zod;
		return e.message ?? (e.message = JSON.stringify(e.def, l, 2)), e.message;
	},
	set: function(e) {
		this._zod.message = e;
	},
	enumerable: !0,
	configurable: !0
}, tt = {
	value: void 0,
	enumerable: !1
}, nt = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]), n = /* @__PURE__ */ t("$ZodError", (e, t) => {
	e.name = "$ZodError", tt.value = t, Object.defineProperty(e, "issues", tt), tt.value = void 0, Object.defineProperty(e, "message", et);
	let n = Object.getPrototypeOf(e);
	nt.has(n) || (nt.add(n), Object.defineProperty(n, "toString", {
		configurable: !0,
		enumerable: !1,
		get() {
			let e = () => this.message;
			return Object.defineProperty(this, "toString", {
				value: e,
				configurable: !0,
				writable: !0
			}), e;
		},
		set(e) {
			Object.defineProperty(this, "toString", {
				value: e,
				configurable: !0,
				writable: !0
			});
		}
	}));
}, void 0, { Parent: Error }), it = /* @__PURE__*/ ((e) => {
	let t = (n, r, i, a) => {
		let o = i ? {
			...i,
			async: !1
		} : { async: !1 }, s = n._zod.run({
			value: r,
			issues: []
		}, o);
		if (s instanceof Promise) throw new E();
		if (s.issues.length) {
			let n = new ((a?.Err) ?? e)(s.issues.map((e) => b(e, o, O())));
			throw p(n, a?.callee ?? t), n;
		}
		return s.value;
	};
	return t;
})(n), at = /* @__PURE__*/ ((e) => {
	let t = async (n, r, i, a) => {
		let o = i ? {
			...i,
			async: !0
		} : { async: !0 }, s = n._zod.run({
			value: r,
			issues: []
		}, o);
		if (s instanceof Promise && (s = await s), s.issues.length) {
			let n = new ((a?.Err) ?? e)(s.issues.map((e) => b(e, o, O())));
			throw p(n, a?.callee ?? t), n;
		}
		return s.value;
	};
	return t;
})(n), ot = /* @__PURE__*/ ((e) => (t, n, r) => {
	let i = r ? {
		...r,
		async: !1
	} : { async: !1 }, a = t._zod.run({
		value: n,
		issues: []
	}, i);
	if (a instanceof Promise) throw new E();
	return a.issues.length ? st(e, a.issues, i) : {
		success: !0,
		data: a.value
	};
})(n);
function st(e, t, n) {
	let r;
	return {
		success: !1,
		get error() {
			return r || (r = new e(t.map((e) => b(e, n, O()))), n = t = void 0), r;
		},
		set error(e) {
			r = e, n = t = void 0;
		}
	};
}
var ct = /* @__PURE__*/ ((e) => async (t, n, r) => {
	let i = r ? {
		...r,
		async: !0
	} : { async: !0 }, a = t._zod.run({
		value: n,
		issues: []
	}, i);
	return a instanceof Promise && (a = await a), a.issues.length ? st(e, a.issues, i) : {
		success: !0,
		data: a.value
	};
})(n), 
// node_modules/zod/v4/core/regexes.js
lt = /^[\s\S]{0,}$/, ut = /^-?\d+(?:\.\d+)?$/, dt = /^(?:true|false)$/i, 
// node_modules/zod/v4/core/checks.js
k = /*@__PURE__*/ t("$ZodCheck", (e, t) => {
	var n;
	e._zod ?? (e._zod = {}), e._zod.def = t, (n = e._zod).onattach ?? (n.onattach = []);
}), en = (e) => {
	let t = e.value;
	return t != null && t.length !== void 0;
}, A = {
	number: "number",
	bigint: "bigint",
	object: "date"
}, r = /*@__PURE__*/ t("$ZodCheckLessThan", (e, t) => {
	k.init(e, t);
	let n = A[typeof t.value];
	e._zod.check = (r) => {
		(t.inclusive ? r.value <= t.value : r.value < t.value) || r.issues.push({
			origin: A[typeof r.value] ?? n,
			code: "too_big",
			maximum: typeof t.value == "object" ? t.value.getTime() : t.value,
			input: r.value,
			inclusive: t.inclusive,
			inst: e,
			continue: !t.abort
		});
	};
}), tn = /*@__PURE__*/ t("$ZodCheckGreaterThan", (e, t) => {
	k.init(e, t);
	let n = A[typeof t.value];
	e._zod.check = (r) => {
		(t.inclusive ? r.value >= t.value : r.value > t.value) || r.issues.push({
			origin: A[typeof r.value] ?? n,
			code: "too_small",
			minimum: typeof t.value == "object" ? t.value.getTime() : t.value,
			input: r.value,
			inclusive: t.inclusive,
			inst: e,
			continue: !t.abort
		});
	};
}), nn = /*@__PURE__*/ t("$ZodCheckMaxLength", (e, t) => {
	var n;
	k.init(e, t), (n = e._zod.def).when ?? (n.when = en), e._zod.check = (n) => {
		let r = n.value, i = r.length;
		if ((typeof r == "string" && i > t.maximum ? ie(r) : i) <= t.maximum) return;
		let a = ae(r);
		n.issues.push({
			origin: a,
			code: "too_big",
			maximum: t.maximum,
			inclusive: !0,
			input: r,
			inst: e,
			continue: !t.abort
		});
	};
}), rn = /*@__PURE__*/ t("$ZodCheckMinLength", (e, t) => {
	var n;
	k.init(e, t), (n = e._zod.def).when ?? (n.when = en), e._zod.check = (n) => {
		let r = n.value, i = r.length;
		if ((typeof r == "string" && i >= t.minimum && i < t.minimum * 2 ? ie(r) : i) >= t.minimum) return;
		let a = ae(r);
		n.issues.push({
			origin: a,
			code: "too_small",
			minimum: t.minimum,
			inclusive: !0,
			input: r,
			inst: e,
			continue: !t.abort
		});
	};
}), an = /*@__PURE__*/ t("$ZodCheckStringFormat", (e, t) => {
	var n, r;
	k.init(e, t), t.pattern ? (n = e._zod).check ?? (n.check = (n) => {
		t.pattern.lastIndex = 0, t.pattern.test(n.value) || n.issues.push({
			origin: "string",
			code: "invalid_format",
			format: t.format,
			input: n.value,
			...t.pattern ? { pattern: t.pattern.toString() } : {},
			inst: e,
			continue: !t.abort
		});
	}) : (r = e._zod).check ?? (r.check = () => {});
}), on = /*@__PURE__*/ t("$ZodCheckRegex", (e, t) => {
	an.init(e, t), e._zod.check = (n) => {
		t.pattern.lastIndex = 0, t.pattern.test(n.value) || n.issues.push({
			origin: "string",
			code: "invalid_format",
			format: "regex",
			input: n.value,
			pattern: t.pattern.toString(),
			inst: e,
			continue: !t.abort
		});
	};
}), sn = /*@__PURE__*/ t("$ZodCheckOverwrite", (e, t) => {
	k.init(e, t), e._zod.check = (e) => {
		e.value = t.tx(e.value);
	};
}), 
// node_modules/zod/v4/core/versions.js
cn = {
	major: 4,
	minor: 6,
	patch: 7
}, 
// node_modules/zod/v4/core/schemas.js
M = /*@__PURE__*/ t("$ZodType", (e, t) => {
	var n;
	e ?? (e = {}), e._zod.def = t, e._zod.bag = e._zod.bag || {}, e._zod.version = cn;
	let r = e._zod.def.checks, i = e._zod.traits.has("$ZodCheck") ? [e, ...r ?? []] : r?.length ? [...r] : [];
	for (let t of i) for (let n of t._zod.onattach) n(e);
	if (i.length === 0) (n = e._zod).deferred ?? (n.deferred = []), e._zod.deferred?.push(() => {
		e._zod.run = e._zod.parse;
	});
	else {
		let t = (t, n, r) => {
			if (t.memo) return t;
			let i = g(t), a;
			for (let o of n) {
				if (o._zod.def.when) {
					if (te(t) || !o._zod.def.when(t)) continue;
				} else if (i) continue;
				let n = t.issues.length, s = o._zod.check(t);
				if (s instanceof Promise && r?.async === !1) throw new E();
				if (a || s instanceof Promise) a = (a ?? Promise.resolve()).then(async () => {
					await s, t.issues.length !== n && (y(t.issues, n, e), i || (i = g(t, n)));
				});
				else {
					if (t.issues.length === n) continue;
					y(t.issues, n, e), i || (i = g(t, n));
				}
			}
			return a ? a.then(() => t) : t;
		}, n = (n, r, a) => {
			if (g(n)) return n.aborted = !0, n;
			let o = t(r, i, a);
			if (o instanceof Promise) {
				if (a.async === !1) throw new E();
				return o.then((t) => e._zod.parse(t, a));
			}
			return e._zod.parse(o, a);
		};
		e._zod.run = (r, a) => {
			if (a.skipChecks) return e._zod.parse(r, a);
			if (a.direction === "backward") {
				let t = e._zod.parse({
					value: r.value,
					issues: []
				}, {
					...a,
					skipChecks: !0
				});
				return t instanceof Promise ? t.then((e) => n(e, r, a)) : n(t, r, a);
			}
			let o = e._zod.parse(r, a);
			if (o instanceof Promise) {
				if (a.async === !1) throw new E();
				return o.then((e) => t(e, i, a));
			}
			return t(o, i, a);
		};
	}
}, {
	get "~standard"() {
		return function(e, t, n) {
			return x(e, t, n, !1);
		}(this, "~standard", function(e) {
			return {
				validate: (t) => {
					let n = { async: !1 };
					try {
						let r = e._zod.run({
							value: t,
							issues: []
						}, n);
						if (!(r instanceof Promise)) return ln(r, n);
					} catch {}
					return un(e, t);
				},
				vendor: "zod",
				version: 1
			};
		}(this));
	},
	set "~standard"(e) {
		x(this, "~standard", e);
	}
}), ln = (e, t) => e.issues.length ? { issues: e.issues.map((e) => b(e, t, O())) } : { value: e.value };
async function un(e, t) {
	let n = { async: !0 };
	return ln(await e._zod.run({
		value: t,
		issues: []
	}, n), n);
}
var dn = /*@__PURE__*/ t("$ZodString", (e, t) => {
	M.init(e, t), e._zod.pattern = t.pattern ?? lt, e._zod.parse = (n, r) => {
		if (t.coerce) try {
			n.value = String(n.value);
		} catch {}
		return typeof n.value == "string" || n.issues.push({
			expected: "string",
			code: "invalid_type",
			input: n.value,
			inst: e
		}), n;
	};
}), er = /*@__PURE__*/ t("$ZodNumber", (e, t) => {
	M.init(e, t), e._zod.pattern = ut, e._zod.parse = (n, r) => {
		if (t.coerce) try {
			n.value = Number(n.value);
		} catch {}
		let i = n.value;
		if (typeof i == "number" && !Number.isNaN(i) && Number.isFinite(i)) return n;
		let a = typeof i == "number" ? Number.isNaN(i) ? "NaN" : Number.isFinite(i) ? void 0 : String(i) : void 0;
		return n.issues.push({
			expected: "number",
			code: "invalid_type",
			input: i,
			inst: e,
			...a ? { received: a } : {}
		}), n;
	};
}), tr = /*@__PURE__*/ t("$ZodBoolean", (e, t) => {
	M.init(e, t), e._zod.pattern = dt, e._zod.parse = (n, r) => {
		if (t.coerce) try {
			n.value = !!n.value;
		} catch {}
		let i = n.value;
		return typeof i == "boolean" || n.issues.push({
			expected: "boolean",
			code: "invalid_type",
			input: i,
			inst: e
		}), n;
	};
}), nr = (e) => Array.isArray(e) ? e.length : -1;
function rr(e, t, n) {
	e.issues.length && t.issues.push(..._(n, e.issues)), t.value[n] = e.value;
}
var ir = /*@__PURE__*/ t("$ZodArray", (e, t) => {
	M.init(e, t);
	let n = D.memoizer;
	n?.attach(e), e._zod.parse = (r, i) => {
		let a = r.value;
		if (!Array.isArray(a)) return r.issues.push({
			expected: "array",
			code: "invalid_type",
			input: a,
			inst: e
		}), r;
		r.value = n ? n.alloc(e, r, Array(a.length), i) : Array(a.length);
		let o = [], s = i?.abortEarly;
		for (let e = 0; e < a.length; e++) {
			let n = a[e], c = t.element._zod.run({
				value: n,
				issues: []
			}, i);
			if (c instanceof Promise) o.push(c.then((t) => rr(t, r, e)));
			else if (rr(c, r, e), s && c.issues.length !== 0 && g(c)) break;
		}
		return o.length ? Promise.all(o).then(() => r) : r;
	}, function(e, t) {
		let n = ne(e._zod.def.checks);
		if (!n.length) return;
		let r = Math.min(...n.map((e) => e[0])), i = e._zod.parse;
		e._zod.parse = (n, a) => {
			let o = t(n.value);
			if (o > r && !a?.skipChecks && a?.direction !== "backward") {
				for (let [t, r] of ne(e._zod.def.checks)) if (o > t && r._zod.def.when(n)) {
					let t = n.issues.length;
					return r._zod.check(n), n.issues[t].continue = !1, y(n.issues, t, e), n;
				}
			}
			return i(n, a);
		};
	}(e, nr);
});
function N(e, t, n, r, i, a) {
	let o = n in r, s = a === "optional";
	if (o || !s || i !== "optional") {
		if (e.issues.length) {
			if (i !== void 0 && s && !o) return;
			t.issues.push(..._(n, e.issues));
		}
		!o && i === void 0 ? e.issues.length || t.issues.push({
			code: "invalid_type",
			expected: "nonoptional",
			input: void 0,
			path: [n]
		}) : e.value === void 0 ? (o || i === "defaulted" && !s) && (t.value[n] = void 0) : t.value[n] = e.value;
	}
}
var ar = [], or = /*@__PURE__*/ t("$ZodObject", (e, t) => {
	M.init(e, t);
	let n = Object.getOwnPropertyDescriptor(t, "shape"), r = n?.get ? n.get.raw : t.shape ?? {};
	if (r) {
		let e = () => {
			let n = { ...r };
			return Object.defineProperty(t, "shape", { value: n }), e.raw = n, n;
		};
		e.raw = r, Object.defineProperty(t, "shape", { get: e });
	}
	let i = function(e) {
		return new u(e);
	}(() => function(e) {
		let t = Object.keys(e.shape), n = Object.getOwnPropertySymbols(e.shape), r = n.length ? n : ar, i = r.length ? [...t, ...r] : t;
		for (let t of i) if (!e.shape?.[t]?._zod?.traits?.has("$ZodType")) throw Error(`Invalid element at key "${String(t)}": expected a Zod schema`);
		let a = function(e) {
			return Object.keys(e).filter((t) => e[t]._zod.optin !== void 0 && e[t]._zod.optout === "optional");
		}(e.shape);
		return {
			...e,
			allKeys: i,
			symbolKeys: r,
			keySet: new Set(t),
			numKeys: t.length,
			optionalKeys: new Set(a)
		};
	}(t));
	w(e, "propValues", (e) => {
		let t = e.def.shape, n = {};
		for (let e in t) {
			let r = t[e]._zod;
			if (r.values) {
				Object.prototype.hasOwnProperty.call(n, e) || f(n, e, /* @__PURE__ */ new Set());
				for (let t of r.values) n[e].add(t);
				r.optin !== void 0 && n[e].add(void 0);
			}
		}
		return n;
	});
	let a = m, o = t.catchall, s, c = D.memoizer;
	c?.attach(e), e._zod.parse = (t, n) => {
		s ?? (s = i.value);
		let r = t.value;
		if (!a(r)) return t.issues.push({
			expected: "object",
			code: "invalid_type",
			input: r,
			inst: e
		}), t;
		t.value = c ? c.alloc(e, t, {}, n) : {};
		let l = [], u = s.shape, d = n?.abortEarly, f = t.issues.length;
		for (let e of s.allKeys) {
			if (d && t.issues.length !== f) {
				if (g(t, f)) break;
				f = t.issues.length;
			}
			if (e === "__proto__") continue;
			let i = u[e], a = i._zod.optin, o = i._zod.optout, s = i._zod.run({
				value: r[e],
				issues: []
			}, n);
			s instanceof Promise ? l.push(s.then((n) => N(n, t, e, r, a, o))) : N(s, t, e, r, a, o);
		}
		return o ? function(e, t, n, r, i, a, o) {
			let s = [], c = i.keySet, l = i.catchall._zod, u = l.def.type, d = l.optin, f = l.optout, p = 0;
			for (let i in t) {
				if (o && n.issues.length !== p) {
					if (g(n, p)) break;
					p = n.issues.length;
				}
				if (c.has(i)) continue;
				if (i === "__proto__") {
					u === "never" && s.push(i);
					continue;
				}
				if (u === "never") {
					s.push(i);
					continue;
				}
				let a = l.run({
					value: t[i],
					issues: []
				}, r);
				a instanceof Promise ? e.push(a.then((e) => N(e, n, i, t, d, f))) : N(a, n, i, t, d, f);
			}
			return s.length && n.issues.push({
				code: "unrecognized_keys",
				keys: s,
				input: t,
				inst: a,
				continue: !0
			}), e.length ? Promise.all(e).then(() => n) : n;
		}(l, r, t, n, i.value, e, d === !0) : l.length ? Promise.all(l).then(() => t) : t;
	};
});
function sr(e, t, n, r) {
	for (let n of e) if (n.issues.length === 0) return t.value = n.value, t;
	let i = e.filter((e) => !g(e));
	return i.length === 1 ? (t.value = i[0].value, i[0]) : (t.issues.push({
		code: "invalid_union",
		input: t.value,
		inst: n,
		errors: e.map((e) => e.issues.map((e) => b(e, r, O())))
	}), t);
}
var cr = /*@__PURE__*/ t("$ZodUnion", (e, t) => {
	M.init(e, t), w(e, "optin", (e) => e.def.options.some((e) => e._zod.optin === "defaulted") ? "defaulted" : e.def.options.some((e) => e._zod.optin !== void 0) ? "optional" : void 0), w(e, "optout", (e) => e.def.options.some((e) => e._zod.optout === "optional") ? "optional" : void 0), w(e, "values", (e) => {
		if (e.def.options.every((e) => e._zod.values)) return new Set(e.def.options.flatMap((e) => Array.from(e._zod.values)));
	}), w(e, "pattern", (e) => {
		if (e.def.options.every((e) => e._zod.pattern)) {
			let t = e.def.options.map((e) => e._zod.pattern);
			return RegExp(`^(${t.map((e) => d(e.source)).join("|")})$`);
		}
	});
	let n = t.options.length === 1 ? t.options[0]._zod.run : null;
	e._zod.parse = (r, i) => {
		if (n) return n(r, i);
		let a = !1, o = [];
		for (let e of t.options) {
			let t = e._zod.run({
				value: r.value,
				issues: []
			}, i);
			if (t instanceof Promise) o.push(t), a = !0;
			else {
				if (t.issues.length === 0) return t;
				o.push(t);
			}
		}
		return a ? Promise.all(o).then((t) => sr(t, r, e, i)) : sr(o, r, e, i);
	};
}), lr = /*@__PURE__*/ t("$ZodRecord", (e, t) => {
	M.init(e, t);
	let n = D.memoizer;
	n?.attach(e), e._zod.parse = (r, i) => {
		let a = r.value;
		if (!function(e) {
			if (m(e) === !1) return !1;
			let t = e.constructor;
			if (t === void 0 || typeof t != "function") return !0;
			let n = t.prototype;
			return m(n) !== !1 && Object.prototype.hasOwnProperty.call(n, "isPrototypeOf") !== !1;
		}(a)) return r.issues.push({
			expected: "record",
			code: "invalid_type",
			input: a,
			inst: e
		}), r;
		let o = [], s = t.keyType._zod.values;
		if (s && !t.partial) {
			r.value = n ? n.alloc(e, r, {}, i) : {};
			let c = /* @__PURE__ */ new Set(), l;
			for (let n of s) if (typeof n == "string" || typeof n == "number" || typeof n == "symbol") {
				if (c.add(typeof n == "number" ? n.toString() : n), n === "__proto__") continue;
				let s = t.keyType._zod.run({
					value: n,
					issues: []
				}, i);
				if (s instanceof Promise) throw Error("Async schemas not supported in object keys currently");
				if (s.issues.length) {
					r.issues.push({
						code: "invalid_key",
						origin: "record",
						issues: s.issues.map((e) => b(e, i, O())),
						input: n,
						path: [n],
						inst: e
					});
					continue;
				}
				let l = s.value;
				if (l === "__proto__") continue;
				let u = t.valueType._zod.run({
					value: a[n],
					issues: []
				}, i);
				u instanceof Promise ? o.push(u.then((e) => {
					e.issues.length && r.issues.push(..._(n, e.issues)), r.value[l] = e.value;
				})) : (u.issues.length && r.issues.push(..._(n, u.issues)), r.value[l] = u.value);
			}
			for (let e in a) if (!c.has(e)) {
				if (t.mode === "loose") {
					if (e === "__proto__") continue;
					r.value[e] = a[e];
				} else l = l ?? [], l.push(e);
			}
			l && l.length > 0 && r.issues.push({
				code: "unrecognized_keys",
				input: a,
				inst: e,
				keys: l,
				continue: !0
			});
		} else {
			r.value = n ? n.alloc(e, r, {}, i) : {};
			let c;
			for (let n of Reflect.ownKeys(a)) {
				if (n === "__proto__" || !Object.prototype.propertyIsEnumerable.call(a, n)) continue;
				let l = t.keyType._zod.run({
					value: n,
					issues: []
				}, i);
				if (l instanceof Promise) throw Error("Async schemas not supported in object keys currently");
				if (typeof n == "string" && ut.test(n) && l.issues.length) {
					let e = t.keyType._zod.run({
						value: Number(n),
						issues: []
					}, i);
					if (e instanceof Promise) throw Error("Async schemas not supported in object keys currently");
					e.issues.length === 0 && (l = e);
				}
				if (l.issues.length) {
					t.mode === "loose" ? r.value[n] = a[n] : s ? (c = c ?? [], c.push(n)) : r.issues.push({
						code: "invalid_key",
						origin: "record",
						issues: l.issues.map((e) => b(e, i, O())),
						input: n,
						path: [n],
						inst: e
					});
					continue;
				}
				let u = l.value;
				if (u === "__proto__") continue;
				let d = t.valueType._zod.run({
					value: a[n],
					issues: []
				}, i);
				d instanceof Promise ? o.push(d.then((e) => {
					e.issues.length && r.issues.push(..._(n, e.issues)), r.value[u] = e.value;
				})) : (d.issues.length && r.issues.push(..._(n, d.issues)), r.value[u] = d.value);
			}
			c && c.length > 0 && r.issues.push({
				code: "unrecognized_keys",
				input: a,
				inst: e,
				keys: c,
				continue: !0
			});
		}
		return o.length ? Promise.all(o).then(() => r) : r;
	};
}), ur = /*@__PURE__*/ t("$ZodLiteral", (e, t) => {
	M.init(e, t);
	let n = new Set(t.values);
	e._zod.values = n, w(e, "pattern", (e) => {
		let t = e.def.values;
		return RegExp(t.length ? `^(${t.map((e) => typeof e == "string" ? ee(e) : e ? ee(e.toString()) : String(e)).join("|")})$` : "^[^\\s\\S]$");
	}), e._zod.parse = (r, i) => {
		let a = r.value;
		return n.has(a) || r.issues.push({
			code: "invalid_value",
			values: t.values,
			input: a,
			inst: e
		}), r;
	};
});
function dr(e, t) {
	return e.value = t.issues.length ? void 0 : t.value, e;
}
var ei = /*@__PURE__*/ t("$ZodOptional", (e, t) => {
	M.init(e, t), w(e, "optin", (e) => e.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional"), e._zod.optout = "optional", w(e, "values", (e) => {
		let t = e.def.innerType._zod.values;
		return t ? /* @__PURE__ */ new Set([...t, void 0]) : void 0;
	}), w(e, "pattern", (e) => {
		let t = e.def.innerType._zod.pattern;
		return t ? RegExp(`^(${d(t.source)})?$`) : void 0;
	}), e._zod.parse = (e, n) => {
		if (e.value === void 0) {
			if (t.innerType._zod.optin !== "defaulted") return e;
			let r = t.innerType._zod.run({
				value: e.value,
				issues: []
			}, n);
			return r instanceof Promise ? r.then((t) => dr(e, t)) : dr(e, r);
		}
		return t.innerType._zod.run(e, n);
	};
}), ti = /*@__PURE__*/ t("$ZodCustom", (e, t) => {
	k.init(e, t), M.init(e, t), e._zod.parse = (e, t) => e, e._zod.check = (n) => {
		let r = n.value, i = t.fn(r);
		if (i instanceof Promise) return i.then((t) => ni(t, n, r, e));
		ni(i, n, r, e);
	};
});
function ni(e, t, n, r) {
	if (!e) {
		let e = {
			code: "custom",
			input: n,
			inst: r,
			path: [...r._zod.def.path ?? []],
			continue: !r._zod.def.abort
		};
		r._zod.def.params && (e.params = r._zod.def.params), t.issues.push(oe(e));
	}
}
// node_modules/zod/v4/core/api.js
function ri(e) {
	return e.checks && (e.checks = [...e.checks]), e;
}
// @__NO_SIDE_EFFECTS__
function P(e, t) {
	return new nn({
		check: "max_length",
		...h(t),
		maximum: e
	});
}
// @__NO_SIDE_EFFECTS__
function ii(e, t) {
	return new rn({
		check: "min_length",
		...h(t),
		minimum: e
	});
}
// @__NO_SIDE_EFFECTS__
function ai(e, t) {
	return new on({
		check: "string_format",
		format: "regex",
		...h(t),
		pattern: e
	});
}
// @__NO_SIDE_EFFECTS__
function oi(e) {
	return new sn({
		check: "overwrite",
		tx: e
	});
}
// @__NO_SIDE_EFFECTS__
function si() {
	return /* @__PURE__ */ oi((e) => e.trim());
}
// node_modules/zod/v4/mini/schemas.js
var F = /*@__PURE__*/ t("ZodMiniType", (e, t) => {
	if (!e._zod) throw Error("Uninitialized schema in ZodMiniType.");
	M.init(e, t), e.def = t, e.type = t.type;
}, {
	get with() {
		return this.check;
	},
	set with(e) {
		x(this, "with", e);
	},
	parse(e, t) {
		return it(this, e, t, { callee: this.parse });
	},
	parseAsync(e, t) {
		return at(this, e, t, { callee: this.parseAsync });
	},
	safeParse(e, t) {
		return ot(this, e, t);
	},
	safeParseAsync(e, t) {
		return ct(this, e, t);
	},
	check(...e) {
		let t = this.def;
		return this.clone({
			...t,
			checks: [...t.checks ?? [], ...e.map((e) => typeof e == "function" ? { _zod: {
				check: e,
				def: { check: "custom" },
				onattach: []
			} } : e)]
		}, { parent: !0 });
	},
	clone(e, t) {
		return function(e, t, n) {
			let r = new e._zod.constr(t ?? e._zod.def);
			return (!t || n?.parent) && (r._zod.parent = e), r;
		}(this, e, t);
	},
	brand() {
		return this;
	},
	register(e, t) {
		return e.add(this, t), this;
	},
	apply(e, ...t) {
		return t.length === 0 ? e(this) : e(this, ...t);
	}
}), ci = /*@__PURE__*/ t("ZodMiniString", (e, t) => {
	dn.init(e, t), F.init(e, t);
});
// @__NO_SIDE_EFFECTS__
function I(e) {
	return /* @__PURE__ */ function(e, t) {
		return new e(ri({
			type: "string",
			...h(t)
		}));
	}(ci, e);
}
var li = /*@__PURE__*/ t("ZodMiniNumber", (e, t) => {
	er.init(e, t), F.init(e, t);
}), ui = /*@__PURE__*/ t("ZodMiniBoolean", (e, t) => {
	tr.init(e, t), F.init(e, t);
}), di = /*@__PURE__*/ t("ZodMiniArray", (e, t) => {
	ir.init(e, t), F.init(e, t);
});
// @__NO_SIDE_EFFECTS__
function ea(e, t) {
	return new di({
		type: "array",
		element: e,
		...h(t)
	});
}
var ta = /*@__PURE__*/ t("ZodMiniObject", (e, t) => {
	or.init(e, t), F.init(e, t), function(e, t, n, r) {
		let i = function(e, t) {
			let n = Object.getPrototypeOf(e);
			return t in n ? void 0 : n;
		}(e, t);
		i && Object.defineProperty(i, t, {
			configurable: !0,
			get() {
				let e = {
					configurable: !0,
					writable: !0,
					enumerable: r,
					value: void 0
				};
				return Object.defineProperty(this, t, e), e.value = n(this), Object.defineProperty(this, t, e), e.value;
			},
			set(e) {
				Object.defineProperty(this, t, {
					configurable: !0,
					writable: !0,
					enumerable: r,
					value: e
				});
			}
		});
	}(e, "shape", (e) => e._zod.def.shape, !1);
});
// @__NO_SIDE_EFFECTS__
function L(e, t) {
	return new ta({
		type: "object",
		shape: e ?? {},
		...h(t)
	});
}
var na = /*@__PURE__*/ t("ZodMiniUnion", (e, t) => {
	cr.init(e, t), F.init(e, t);
}), ra = /*@__PURE__*/ t("ZodMiniRecord", (e, t) => {
	lr.init(e, t), F.init(e, t);
}), ia = /*@__PURE__*/ t("ZodMiniLiteral", (e, t) => {
	ur.init(e, t), F.init(e, t);
}), aa = /*@__PURE__*/ t("ZodMiniOptional", (e, t) => {
	ei.init(e, t), F.init(e, t);
});
// @__NO_SIDE_EFFECTS__
function R(e) {
	return new aa({
		type: "optional",
		innerType: e
	});
}
var oa = /*@__PURE__*/ t("ZodMiniCustom", (e, t) => {
	ti.init(e, t), F.init(e, t);
});
// @__NO_SIDE_EFFECTS__
function z(e, t = {}) {
	return /* @__PURE__ */ function(e, t, n) {
		return new e({
			type: "custom",
			check: "custom",
			fn: t,
			...h(n)
		});
	}(oa, e, t);
}
// packages/hub-client/src/schema.ts
var sa = 1, B = (e) => (/* @__PURE__ */ I()).check(/* @__PURE__ */ si(), /* @__PURE__ */ ii(1), /* @__PURE__ */ P(e)), V = (/* @__PURE__ */ I()).check(/* @__PURE__ */ ai(/^[a-z0-9][a-z0-9-]{0,63}$/, "usá minúsculas, números y guiones")), ca = (/* @__PURE__ */ I()).check(/* @__PURE__ */ P(2e3), /* @__PURE__ */ z((e) => {
	try {
		return ["http:", "https:"].includes(new URL(e).protocol);
	} catch {
		return !1;
	}
}, "tiene que ser una dirección http(s) completa")), la = /^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/, H = (/* @__PURE__ */ I()).check(/* @__PURE__ */ z((e) => {
	let t = la.exec(e);
	if (!t || Number.isNaN(Date.parse(e))) return !1;
	let [n, r, i] = [
		Number(t[1]),
		Number(t[2]),
		Number(t[3])
	], a = new Date(Date.UTC(n, r - 1, i));
	return a.getUTCMonth() === r - 1 && a.getUTCDate() === i;
}, "tiene que ser YYYY-MM-DD o ISO 8601")), U = (/* @__PURE__ */ function(e) {
	return /* @__PURE__ */ function(e, t) {
		return new e(ri({
			type: "number",
			checks: [],
			...h(t)
		}));
	}(li, e);
}()).check(/* @__PURE__ */ z(Number.isFinite, "tiene que ser un número finito")), W = U.check(/* @__PURE__ */ new tn({
	check: "greater_than",
	...h(void 0),
	value: 0,
	inclusive: !0
})), ua = /* @__PURE__ */ L({
	id: B(120),
	name: B(120),
	current: U,
	target: U,
	unit: (/* @__PURE__ */ I()).check(/* @__PURE__ */ P(24)),
	completed: /* @__PURE__ */ function(e) {
		return /* @__PURE__ */ function(e, t) {
			return new e({
				type: "boolean",
				...h(t)
			});
		}(ui, e);
	}()
}), G = /* @__PURE__ */ L({
	id: B(200),
	date: H,
	description: B(300),
	category: /* @__PURE__ */ R((/* @__PURE__ */ I()).check(/* @__PURE__ */ si(), /* @__PURE__ */ oi((e) => e.toLowerCase()), /* @__PURE__ */ ii(1), /* @__PURE__ */ P(40)))
}), da = /* @__PURE__ */ L({
	appId: V,
	appName: B(80),
	appDescription: (/* @__PURE__ */ I()).check(/* @__PURE__ */ P(300)),
	appUrl: ca,
	icon: (/* @__PURE__ */ I()).check(/* @__PURE__ */ P(40)),
	color: /* @__PURE__ */ R((/* @__PURE__ */ I()).check(/* @__PURE__ */ ai(/^#[0-9a-f]{6}$/i, "tiene que ser #rrggbb"))),
	protocolVersion: /* @__PURE__ */ function(e, t) {
		return new ia({
			type: "literal",
			values: Array.isArray(e) ? e : [e],
			...h(t)
		});
	}(1),
	lastUpdated: H,
	lastActivity: /* @__PURE__ */ R(H),
	level: /* @__PURE__ */ R(W),
	xp: /* @__PURE__ */ R(W),
	progress: /* @__PURE__ */ R(W.check(/* @__PURE__ */ new r({
		check: "less_than",
		...h(void 0),
		value: 100,
		inclusive: !0
	}))),
	stats: /* @__PURE__ */ R((/* @__PURE__ */ function(e, t, n) {
		return !t || !t._zod ? new ra({
			type: "record",
			keyType: /* @__PURE__ */ I(),
			valueType: e,
			...h(t)
		}) : new ra({
			type: "record",
			keyType: e,
			valueType: t,
			...h(n)
		});
	}((/* @__PURE__ */ I()).check(/* @__PURE__ */ P(60)), /* @__PURE__ */ function(e, t) {
		return new na({
			type: "union",
			options: e,
			...h(t)
		});
	}([U, (/* @__PURE__ */ I()).check(/* @__PURE__ */ P(120))]))).check(/* @__PURE__ */ z((e) => Object.keys(e).length <= 24, "admite hasta 24 datos"))),
	goals: /* @__PURE__ */ R((/* @__PURE__ */ ea(ua)).check(/* @__PURE__ */ P(50)))
}), eo = /* @__PURE__ */ R((/* @__PURE__ */ ea(G)).check(/* @__PURE__ */ P(500))), to = /* @__PURE__ */ L({
	id: B(200),
	date: H,
	format: B(60),
	formatVersion: B(20),
	fileName: /* @__PURE__ */ R((/* @__PURE__ */ I()).check(/* @__PURE__ */ P(200))),
	sizeBytes: /* @__PURE__ */ R(W),
	note: /* @__PURE__ */ R((/* @__PURE__ */ I()).check(/* @__PURE__ */ P(300)))
});
// \0@oxc-project+runtime@0.164.0/helpers/esm/typeof.js
function K(e) {
	"@babel/helpers - typeof";
	return K = typeof Symbol == "function" && typeof Symbol.iterator == "symbol" ? function(e) {
		return typeof e;
	} : function(e) {
		return e && typeof Symbol == "function" && e.constructor === Symbol && e !== Symbol.prototype ? "symbol" : typeof e;
	}, K(e);
}
// packages/hub-client/src/index.ts
var no = 5e3, q = class extends Error {
	constructor(e, t) {
		super(t), (
		// \0@oxc-project+runtime@0.164.0/helpers/esm/defineProperty.js
		function(e, t, n) {
			return (t = (
			// \0@oxc-project+runtime@0.164.0/helpers/esm/toPropertyKey.js
			function(e) {
				var t = (
				// \0@oxc-project+runtime@0.164.0/helpers/esm/toPrimitive.js
				function(e, t) {
					if (K(e) != "object" || !e) return e;
					var n;
					if (typeof Symbol < "u" && (n = e[Symbol.toPrimitive]) !== void 0) {
						var r = n.call(e, t);
						if (K(r) != "object") return r;
						throw TypeError("@@toPrimitive must return a primitive value.");
					}
					return String(e);
				})(e, "string");
				return K(t) == "symbol" ? t : t + "";
			})(t)) in e ? Object.defineProperty(e, t, {
				value: n,
				enumerable: !0,
				configurable: !0,
				writable: !0
			}) : e[t] = n, e;
		})(this, "code", void 0), this.code = e;
	}
}, ro = {
	QuotaExceededError: ["quota", "No queda espacio de almacenamiento en el navegador."],
	InvalidStateError: ["unavailable", "El navegador no permite usar IndexedDB en este modo."],
	SecurityError: ["unavailable", "El navegador bloqueó el almacenamiento local."],
	TimeoutError: ["storage", "La base compartida no respondió. Cerrá otras pestañas y probá de nuevo."]
};
async function J(e) {
	try {
		return {
			ok: !0,
			value: await e()
		};
	} catch (e) {
		if (e instanceof q) return {
			ok: !1,
			code: e.code,
			message: e.message
		};
		let t = e, [n, r] = ro[t?.name ?? ""] ?? ["storage", `Error de almacenamiento: ${t?.message ?? "desconocido"}`];
		return {
			ok: !1,
			code: n,
			message: r
		};
	}
}
function Y(e, t) {
	let n = e.safeParse(t);
	if (!n.success) throw new q("invalid", n.error.issues.slice(0, 4).map((e) => `${e.path.map(String).join(".") || "datos"}: ${e.message}`).join("; "));
	return n.data;
}
function io(e) {
	try {
		let t = new URL(String(e));
		return `${t.origin}/${t.pathname.split("/")[1] ?? ""}`;
	} catch {
		return "";
	}
}
var X = (e) => IDBKeyRange.bound([e], [e, []]), ao = (e, t) => Date.parse(e.date) - Date.parse(t.date);
async function oo(e, t, n) {
	let r = new Map((await o(e.getAll(X(t)))).map((e) => [e.id, e]));
	for (let i of n) {
		let n = r.get(i.id);
		r.delete(i.id), n && n.date === i.date && n.description === i.description && n.category === i.category || await o(e.put({
			...i,
			appId: t
		}));
	}
	for (let n of r.keys()) await o(e.delete([t, n]));
}
function so(e = []) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e) {
		let e = G.safeParse(n);
		e.success && t.set(e.data.id, e.data);
	}
	return [...t.values()].sort(ao).slice(-5e3);
}
async function co(e, t, n) {
	if (!n.length) return;
	for (let r of n) await o(e.put({
		...r,
		appId: t
	}));
	let r = await o(e.count(X(t)));
	if (r <= 5e3) return;
	let i = await o(e.getAll(X(t)));
	i.sort(ao);
	for (let n of i.slice(0, r - no)) await o(e.delete([t, n.id]));
}
var Z = {
	publishHubSummary: (e, t = {}) => J(async () => {
		let { recentEvents: n, ...r } = e, i = Y(da, {
			...r,
			protocolVersion: 1,
			lastUpdated: r.lastUpdated ?? (/* @__PURE__ */ new Date()).toISOString()
		}), a = t.replaceEvents ? so(n) : Y(eo, n) ?? [];
		return await s("readwrite", async ({ manifests: e, events: n }) => {
			let r = await o(e.get(i.appId));
			if (r && typeof r.protocolVersion == "number" && r.protocolVersion > 1) throw new q("incompatible", "Hay un resumen publicado con una versión más nueva del protocolo.");
			if (r && !t.takeover && io(r.appUrl) !== io(i.appUrl)) throw new q("conflict", `Otra dirección ya publica como «${i.appId}» (${String(r.appUrl)}). Usá otro appId, o takeover si la app se mudó.`);
			await o(e.put(i)), await (t.replaceEvents ? oo : co)(n, i.appId, a);
		}), c({
			type: "changed",
			appId: i.appId
		}), a.length ? {
			...i,
			recentEvents: a
		} : i;
	}),
	getHubSummary: (e) => J(async () => {
		Y(V, e);
		let t = await s("readonly", ({ manifests: t }) => o(t.get(e)));
		return t === void 0 ? null : Y(da, t);
	}),
	removeHubSummary: (e, t = {}) => J(async () => {
		Y(V, e), await s("readwrite", async ({ manifests: n, events: r }) => {
			await o(n.delete(e)), t.events && await o(r.delete(X(e)));
		}), c({
			type: "changed",
			appId: e
		});
	}),
	publishHubEvent: (e, t) => J(async () => {
		Y(V, e);
		let n = (Array.isArray(t) ? t : [t]).map((e) => Y(G, e));
		return await s("readwrite", ({ events: t }) => co(t, e, n)), c({
			type: "changed",
			appId: e
		}), n.length;
	}),
	removeHubEvent: (e, t) => J(async () => {
		Y(V, e), await s("readwrite", ({ events: n }) => o(n.delete([e, t]))), c({
			type: "changed",
			appId: e
		});
	}),
	publishHubBackup: (e, t) => J(async () => {
		Y(V, e);
		let n = Y(to, t);
		await s("readwrite", async ({ backups: t }) => {
			await o(t.get([e, n.id])) === void 0 && await o(t.add({
				...n,
				appId: e
			}));
		}), c({
			type: "changed",
			appId: e
		});
	}),
	onHubBackupRequest: (e, t) => function(e) {
		if (typeof BroadcastChannel > "u") return () => void 0;
		let t = new BroadcastChannel(de);
		return t.onmessage = (t) => {
			let n = t.data;
			n && typeof n == "object" && typeof n.type == "string" && e(n);
		}, () => t.close();
	}((n) => {
		n.type === "backup-request" && n.appId === e && (c({
			type: "backup-ack",
			appId: e,
			requestId: n.requestId
		}), t());
	}),
	scheduleHubSync: (e, t = 1500) => {
		Q = e, clearTimeout($), $ = setTimeout(uo, t), lo || typeof document > "u" || (lo = !0, document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && uo()));
	},
	offerHubBackup: (e, t) => Z.onHubBackupRequest(e, () => function(e) {
		let t = "personal-hub-backup";
		document.getElementById(t)?.remove();
		let n = document.createElement("div");
		n.id = t, n.setAttribute("role", "alert"), n.style.cssText = "position:fixed;z-index:2147483000;left:50%;top:16px;transform:translateX(-50%);display:flex;flex-wrap:wrap;gap:12px;align-items:center;box-sizing:border-box;width:max-content;max-width:calc(100vw - 32px);padding:12px 16px;border:1px solid #3a6078;border-radius:4px;background:#0a1824;color:#e6f0f6;font:15px/1.4 system-ui,sans-serif;box-shadow:0 12px 40px #000a";
		let r = document.createElement("span");
		r.textContent = "Personal Hub pide un respaldo de esta aplicación.";
		let i = (e, t, r) => {
			let i = document.createElement("button");
			return i.type = "button", i.textContent = e, i.style.cssText = `min-height:40px;padding:0 14px;border-radius:3px;font:inherit;cursor:pointer;${t}`, i.addEventListener("click", () => {
				n.remove(), r();
			}), i;
		};
		n.append(r, i("Descargar respaldo", "border:0;background:#ffc06a;color:#14202a;font-weight:600", e), i("Ahora no", "border:1px solid #3a6078;background:transparent;color:inherit", () => void 0)), document.body.append(n);
	}(t))
}, Q = null, $, lo = !1;
function uo() {
	clearTimeout($);
	let e = Q;
	if (Q = null, e) try {
		let t = e();
		if (!t) return;
		Z.publishHubSummary(t, { replaceEvents: !0 }).then((e) => {
			e.ok || console.warn("Personal Hub:", e.message);
		});
	} catch (e) {
		console.warn("Personal Hub:", e);
	}
}
var { publishHubSummary: es, getHubSummary: ts, removeHubSummary: ns, publishHubEvent: rs, removeHubEvent: is, publishHubBackup: as, onHubBackupRequest: os, scheduleHubSync: ss, offerHubBackup: cs } = Z;
export { no as MAX_EVENTS_PER_APP, sa as PROTOCOL_VERSION, ts as getHubSummary, cs as offerHubBackup, os as onHubBackupRequest, as as publishHubBackup, rs as publishHubEvent, es as publishHubSummary, is as removeHubEvent, ns as removeHubSummary, ss as scheduleHubSync };
