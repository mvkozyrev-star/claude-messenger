// src/platform/manifest.ts
var DB_RULES = [
	{
		path: "",
		read: "view",
		write: "admin"
	},
	{
		path: "msg",
		read: "interact",
		write: "admin"
	},
	{
		path: "msg/{self}",
		read: "interact",
		write: "interact"
	},
	{
		path: "members",
		read: "interact",
		write: "admin"
	},
	{
		path: "members/{self}",
		read: "interact",
		write: "interact"
	},
	{
		path: "keys",
		read: "interact",
		write: "admin"
	},
	{
		path: "keys/{self}",
		read: "interact",
		write: "interact"
	},
	{
		path: "dms",
		read: "interact",
		write: "admin"
	},
	{
		path: "dms/{self}",
		read: "interact",
		write: "interact"
	},
	{
		path: "spike",
		read: "interact",
		write: "admin"
	},
	{
		path: "spike/{self}",
		read: "interact",
		write: "interact"
	},
	{
		path: "data/users/{self}",
		read: "interact",
		write: "interact"
	}
];
var RANK = {
	view: 0,
	interact: 1,
	admin: 2,
	owner: 3
};
function rank(r) {
	return r === "self" ? Number.POSITIVE_INFINITY : RANK[r];
}
/** The lower of two requirements (the one that gives the viewer more). */
function easier(a, b) {
	return rank(a) <= rank(b) ? a : b;
}
/**
* Minimum level needed for `action` at `path` for viewer `uid`.
* Model of the contract text in db.d.ts:
* - root defaults read:view, write:interact; a rule applies to its path and below;
* - a `{self}` rule names each viewer's own subtree under its prefix; on a
*   sibling's subtree only the prefix rule applies, and with no prefix rule the
*   sibling's subtree is private ("self");
* - on the viewer's own subtree, whichever of the two rules gives more;
* - data/users/{self} always exists implicitly (private siblings).
*/
function required(rules, path, action, uid) {
	const segs = path === "" ? [] : path.split("/");
	const find = (p) => rules.find((r) => r.path === p);
	let req = {
		read: "view",
		write: "interact"
	};
	const root = find("");
	if (root) req = {
		read: root.read ?? req.read,
		write: root.write ?? req.write
	};
	for (let i = 1; i <= segs.length; i++) {
		const parent = segs.slice(0, i - 1).join("/");
		const prefix = segs.slice(0, i).join("/");
		const seg = segs[i - 1];
		const selfPath = (parent ? parent + "/" : "") + "{self}";
		let selfRule = find(selfPath);
		if (!selfRule && parent === "data/users") selfRule = { path: selfPath };
		if (selfRule) {
			if (uid !== null && seg === uid) req = {
				read: easier(req.read, selfRule.read ?? req.read),
				write: easier(req.write, selfRule.write ?? req.write)
			};
			else if (!find(parent) || parent === "data/users") req = {
				read: "self",
				write: "self"
			};
		}
		const lit = find(prefix);
		if (lit) req = {
			read: lit.read ?? req.read,
			write: lit.write ?? req.write
		};
	}
	return req[action];
}
function allowed(rules, path, action, uid, level) {
	if (level === null) return false;
	return rank(level) >= rank(required(rules, path, action, uid));
}
export { allowed as n, DB_RULES as t };
