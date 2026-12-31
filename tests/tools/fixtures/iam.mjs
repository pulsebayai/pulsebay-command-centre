// 16: just enough of CloudFormation and of AWS's permission rules to ask infra/aws/*.json "may this person do that?"
// without an AWS account. Only what those two templates use; anything else throws, so nothing passes by not being understood.

/** A template with its parameters filled in: { Name: resource } without the ones whose condition is false. ARNs are the real ones for the names it gives */
export function build(template, { account, region = "ap-south-1", ...given }) {
  const params = Object.fromEntries(Object.entries(template.Parameters ?? {}).map(([k, p]) => {
    const v = given[k] ?? p.Default;
    if (v === undefined) throw new Error(`parameter ${k} is missing`);
    if (p.AllowedValues && !p.AllowedValues.includes(v)) throw new Error(`${k} can't be ${v}`);
    if (p.AllowedPattern && !new RegExp(`^(?:${p.AllowedPattern})$`).test(v)) throw new Error(`${k} doesn't match ${p.AllowedPattern}`);
    return [k, v];
  }));
  const pseudo = { "AWS::AccountId": account, "AWS::Region": region, "AWS::Partition": "aws", "AWS::NoValue": undefined };
  const condition = (name) => {
    const c = typeof name === "string" ? template.Conditions[name] : name;
    if (c === undefined) throw new Error(`no condition ${name}`);
    return value(c);
  };
  const nameOf = (r) => { const p = value(r.Properties ?? {}); return p.BucketName ?? p.RoleName ?? p.UserName ?? p.TopicName ?? p.LogGroupName ?? p.TrailName; };
  const attr = (id, a) => {
    const r = template.Resources[id];
    if (!r) throw new Error(`no resource ${id}`);
    if (a !== "Arn" && a !== "TopicArn") throw new Error(`attribute ${id}.${a}`);
    switch (r.Type) {
      case "AWS::S3::Bucket": return `arn:aws:s3:::${nameOf(r)}`;
      case "AWS::KMS::Key": return `arn:aws:kms:${region}:${account}:key/${id}`;
      case "AWS::IAM::Role": return `arn:aws:iam::${account}:role/${nameOf(r)}`;
      case "AWS::IAM::User": return `arn:aws:iam::${account}:user/${nameOf(r)}`;
      case "AWS::IAM::OIDCProvider": return `arn:aws:iam::${account}:oidc-provider/${value(r.Properties.Url).replace("https://", "")}`;
      case "AWS::Logs::LogGroup": return `arn:aws:logs:${region}:${account}:log-group:${nameOf(r)}:*`;
      case "AWS::SNS::Topic": return `arn:aws:sns:${region}:${account}:${nameOf(r)}`;
      default: throw new Error(`Arn of a ${r.Type}`);
    }
  };
  const ref = (id) => {
    if (id in pseudo) return pseudo[id];
    if (id in params) return params[id];
    const r = template.Resources[id];
    if (!r) throw new Error(`Ref ${id}`);
    return r.Type === "AWS::SNS::Topic" || r.Type === "AWS::IAM::OIDCProvider" ? attr(id, "Arn") : r.Type === "AWS::KMS::Key" ? id : nameOf(r);
  };
  function value(v) {
    if (Array.isArray(v)) return v.map(value).filter((x) => x !== undefined);
    if (v === null || typeof v !== "object") return v;
    const [k, ...more] = Object.keys(v);
    if (more.length === 0 && k) {
      if (k === "Ref") return ref(v.Ref);
      if (k === "Condition" && typeof v.Condition === "string") return condition(v.Condition);
      if (k === "Fn::GetAtt") return attr(...v[k]);
      if (k === "Fn::Sub") return v[k].replace(/\$\{([\w:.]+)\}/g, (_, n) => { const [id, a] = n.includes("::") ? [n] : n.split("."); const x = a ? attr(id, a) : ref(id); if (x === undefined) throw new Error(`Sub ${n}`); return x; });
      if (k === "Fn::If") return value(v[k][condition(v[k][0]) ? 1 : 2]);
      if (k === "Fn::FindInMap") { const [m, a, b] = v[k].map(value); const x = template.Mappings[m][a][b]; if (x === undefined) throw new Error(`map ${m} ${a} ${b}`); return x; }
      if (k === "Fn::Equals") { const [a, b] = v[k].map(value); return a === b; }
      if (k === "Fn::Not") return !value(v[k][0]);
      if (k === "Fn::Or") return v[k].map(value).some(Boolean);
      if (k.startsWith("Fn::")) throw new Error(k);
    }
    return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, value(b)]).filter(([, b]) => b !== undefined));
  }
  return Object.fromEntries(Object.entries(template.Resources).filter(([, r]) => !r.Condition || condition(r.Condition)).map(([id, r]) => [id, { ...r, Properties: value(r.Properties ?? {}) }]));
}

const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const like = (pattern, s) => new RegExp(`^${String(pattern).replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replaceAll("?", ".")}$`, "s").test(String(s));
const accountOf = (arn) => arn.split(":")[4];

function conditionsHold(cond, ctx) {
  return Object.entries(cond ?? {}).every(([op, keys]) => Object.entries(keys).every(([key, wanted]) => {
    const got = ctx[key], ifExists = op.endsWith("IfExists"), kind = op.replace("IfExists", "");
    const want = list(wanted).map(String);
    if (kind === "Null") return want.includes(String(got === undefined));
    if (got === undefined) return ifExists || kind.includes("Not");
    switch (kind) {
      case "StringEquals": return want.includes(String(got));
      case "StringNotEquals": return !want.includes(String(got));
      case "StringLike": case "ArnLike": case "ArnEquals": return want.some((w) => like(w, got));
      case "StringNotLike": case "ArnNotLike": case "ArnNotEquals": return !want.some((w) => like(w, got));
      case "Bool": return want.includes(String(got));
      case "NumericLessThan": return Number(got) < Number(want[0]);
      default: throw new Error(`condition ${op}`);
    }
  }));
}
function principalIs(p, who) {
  if (p === "*") return true;
  if (p?.Service !== undefined) return list(p.Service).includes(who);
  return list(p?.AWS).some((a) => a === "*" || a === who || (who.startsWith("arn:") && a === `arn:aws:iam::${accountOf(who)}:root`));
}
const hits = (statements, { who, action, resource, ctx }) => statements.filter((s) => {
  if (s.NotAction || s.NotPrincipal || s.NotResource) throw new Error("NotAction, NotPrincipal and NotResource aren't used here");
  return (s.Principal === undefined || principalIs(s.Principal, who)) && list(s.Action).some((a) => like(a.toLowerCase(), action.toLowerCase())) && list(s.Resource).some((r) => like(r, resource)) && conditionsHold(s.Condition, ctx);
});

/** One resource's inline and attached statements */
export const statementsOf = (r) => list(r.Properties.Policies).flatMap((p) => list(p.PolicyDocument.Statement));

/**
 * May `who` do `action` on `resource`?  own: their own permissions; on: the bucket's or the key's policy; owner: the account the resource is in.
 * Same account: either one is enough for a bucket, and a key needs its own policy (or that policy's trust in the account) too.
 * Another account: both have to allow it. A deny always wins.
 */
export function may({ who, own = [], on = [], owner, action, resource, ctx = {} }) {
  const c = { "aws:SecureTransport": "true", "s3:TlsVersion": "1.3", "aws:PrincipalArn": who.startsWith("arn:") ? who : undefined, ...ctx };
  const mine = hits(own, { who, action, resource, ctx: c }), theirs = hits(on, { who, action, resource: on.wholeKey ? "*" : resource, ctx: c });
  if ([...mine, ...theirs].some((s) => s.Effect === "Deny")) return false;
  const a = mine.length > 0, b = theirs.length > 0;
  if (!who.startsWith("arn:")) return b;
  if (accountOf(who) !== owner) return a && b;
  return on.wholeKey ? b && (a || theirs.some((s) => list(s.Principal?.AWS).includes(who))) : a || b;
}
