# Embedded by todo_graph.rs. Only a structured request arrives on stdin.
# Keep the SDK's account and credentials inside the authentication process.
$ErrorActionPreference = 'Stop'
$WarningPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$base = 'https://graph.microsoft.com/v1.0/me/todo/lists'
function Send-Result($value) {
    [Console]::WriteLine((ConvertTo-Json -InputObject $value -Depth 14 -Compress))
}
function Invoke-Tasks($url, $method='GET', $body=$null, $etag=$null) {
    $uri=[Uri]$url
    if ($uri.Scheme -ne 'https' -or $uri.Host -ne 'graph.microsoft.com' -or !$uri.IsDefaultPort -or $uri.UserInfo -or $uri.AbsolutePath -notmatch '^/v1\.0/(me|users/[^/]+)/todo/lists(/[^/]+/tasks(/[^/]+)?)?$') {throw 'response'}
    $headers=@{Prefer='outlook.timezone="UTC"'}
    if ($etag) {$headers['If-Match']=$etag}
    $parameters=@{ Uri=$uri; Method=$method; OutputType='HttpResponseMessage'; Headers=$headers; SkipHttpErrorCheck=$true }
    if($null -ne $body) {
        $parameters.ContentType='application/json; charset=utf-8'
        $parameters.Body=ConvertTo-Json -InputObject $body -Compress -Depth 10
    }
    $response=Invoke-MgGraphRequest @parameters
    try {
        $status=[int]$response.StatusCode
        if ($status -eq 204) {return $null}
        if ($status -eq 429) {throw 'rate-limit'}
        if ($status -in 401,403) {throw 'permission'}
        if ($status -eq 404) {throw 'missing'}
        if ($status -in 409,412) {throw 'conflict'}
        if ($status -eq 410) {throw 'expired'}
        if ($status -eq 400) {throw 'request'}
        if ($status -ge 500) {throw 'offline'}
        if (!$response.IsSuccessStatusCode) {throw 'response'}
        $raw=$response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        if ($raw.Length -gt 8388608) {throw 'too-large'}
        return ConvertFrom-Json -InputObject $raw
    } finally { $response.Dispose() }
}
function Get-Time($value){
    if (!$value.dateTime) {return $null}
    $stamp=[datetime]::Parse($value.dateTime,[cultureinfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
    if($stamp.Kind -eq [DateTimeKind]::Unspecified){
        $zone=[TimeZoneInfo]::FindSystemTimeZoneById($value.timeZone)
        $stamp=[TimeZoneInfo]::ConvertTimeToUtc($stamp,$zone)
    }
    return ([DateTimeOffset]$stamp).ToUnixTimeMilliseconds()
}
function Read-Task($item) {
    if(!$item.id){throw 'response'}
    if ($item.'@removed' -or $item.'@odata.removed') { return @{id=$item.id; removed=$true} }
    if (!$item.title) {throw 'response'}
    $alert=$null
    if($item.isReminderOn) { $alert=Get-Time $item.reminderDateTime }
    $remote=@{
        id=$item.id; text=$item.title; done=($item.status -eq 'completed'); starred=($item.importance -eq 'high')
        due=(Get-Time $item.dueDateTime); alertAt=$alert; doneAt=(Get-Time $item.completedDateTime)
        etag=$item.'@odata.etag'; modified=$item.lastModifiedDateTime
    }
    foreach($link in $item.linkedResources){
        if ($link.applicationName -eq 'Crest' -and $link.externalId) {$remote.origin=$link.externalId}
    }
    return $remote
}
function Read-Pages($url,[bool]$lists) {
    $rows=[Collections.Generic.List[object]]::new()
    for($page=0;$page -lt 200;$page++){
        $r=Invoke-Tasks $url
        if ($null -eq $r.value) {throw 'response'}
        foreach($v in $r.value) {
            if ($lists) {
                if (!$v.id -or !$v.displayName){throw 'response'}
                $rows.Add(@{id=$v.id; name=$v.displayName; defaultList=($v.wellknownListName -eq 'defaultList')})
            } else {
                $rows.Add((Read-Task $v))
            }
            if ($rows.Count -gt 12000) {throw 'too-large'}
        }
        $url=$r.'@odata.nextLink'
        if (!$url) { return @{items=$rows.ToArray(); cursor=$r.'@odata.deltaLink'} }
    }
    throw 'too-large'
}
function Get-Code($failure) {
    $known=@('permission','missing','conflict','expired','response','request','too-large','rate-limit','account','module','offline')
    if($failure.Exception.Message -in $known){return $failure.Exception.Message}
    if($failure.Exception.Message -match 'AADSTS|authentication|Connect-MgGraph|InteractiveBrowserCredential|device code'){return 'permission'}
    return 'offline'
}
try {
    $req=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
    if(!(Test-Path -LiteralPath $modulePath)){throw 'module'}
    Import-Module -Name $modulePath
    # Personal accounts can have opaque tokens and no account string in Get-MgContext.
    # Use the immutable identity of the default task list as our account boundary.
    Connect-MgGraph -TenantId 'consumers' -Scopes 'Tasks.ReadWrite' -ContextScope CurrentUser -NoWelcome | Out-Null
    $lists=Read-Pages $base $true
    $default=@($lists.items | Where-Object {$_.defaultList})
    if($default.Count -ne 1){throw 'account'}
    $key=[Text.Encoding]::UTF8.GetBytes($default[0].id)
    $identity=[Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash($key))
    if($req.account -and $req.account -cne $identity){throw 'account'}
    if($req.action -eq 'lists'){
        Send-Result @{account=$identity; choices=$lists.items}
        exit 0
    }
    if(!$req.account){throw 'account'}
    if($req.action -eq 'pull'){
        $all=[Collections.Generic.List[object]]::new()
        foreach($list in $req.lists){
            if($lists.items.id -cnotcontains $list.id) {
                $all.Add(@{id=$list.id;missing=$true;items=@();full=$false;cursor=$null})
                continue
            }
            $tasks=$base+'/'+[Uri]::EscapeDataString($list.id)+'/tasks'
            $first=$tasks+'/delta'
            $url=$first
            if ($list.cursor) {$url=$list.cursor}
            $full=(!$list.cursor)
            try {
                $result=Read-Pages $url $false
                if(!$result.cursor){throw 'response'}
            } catch {
                if ((Get-Code $_) -notin 'expired','request','response','missing') {throw}
                $full=$true
                $result=Read-Pages ($tasks+'?$top=50&$expand=linkedResources') $false
            }
            if ($list.recover) {
                $result=Read-Pages ($tasks+'?$top=50&$expand=linkedResources') $false
                $full=$true
            }
            $all.Add(@{id=$list.id;items=$result.items;cursor=$result.cursor;full=$full})
        }
        Send-Result @{lists=$all.ToArray();choices=$lists.items}
        exit 0
    }
    if($req.action -ne 'write'){throw 'request'}
    $out=[Collections.Generic.List[object]]::new()
    foreach($op in $req.operations) {
        $url=$base+'/'+[Uri]::EscapeDataString($op.list)+'/tasks'
        try {
            if ($op.id) {
                $url+='/'+[Uri]::EscapeDataString($op.id)
                if ($op.etag -or $op.modified) {
                    $fresh=Invoke-Tasks $url
                    if ($op.etag) {
                        if ($fresh.'@odata.etag' -cne $op.etag) {throw 'conflict'}
                    } elseif ($fresh.lastModifiedDateTime -ne $op.modified) {throw 'conflict'}
                } else {
                    throw 'conflict'
                }
            }
            if ($op.method -eq 'DELETE') {
                $null=Invoke-Tasks $url 'DELETE' $null $op.etag
                $out.Add(@{key=$op.key;deleted=$true})
            } else {
                $saved=Invoke-Tasks $url $op.method $op.body $op.etag
                if (!$saved -and $op.id){$saved=Invoke-Tasks $url}
                $out.Add(@{key=$op.key;task=(Read-Task $saved)})
            }
        } catch {
            $code=Get-Code $_
            if ($code -eq 'missing' -and $op.method -eq 'DELETE') { $out.Add(@{key=$op.key;deleted=$true}); continue }
            $out.Add(@{key=$op.key;error=$code})
            if ($code -in 'offline','rate-limit','permission','account') {break}
        }
    }
    Send-Result @{results=$out.ToArray()}
} catch { Send-Result @{error=(Get-Code $_)} }
