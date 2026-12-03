package com.fovyn.health

import android.util.Log
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

// Match the existing Fovyn brand: --green, --deep, --stone, --muted and --lime.
private val Green=Color(0xFF173F34)
private val Deep=Color(0xFF0D3028)
private val Stone=Color(0xFFF4F2ED)
private val Muted=Color(0xFF53675D)
private val Lime=Color(0xFFB6D64B)
private val Line=Color(0xFFDCE0D8)
private val SoftGreen=Color(0xFFE3EBD8)
private val Warning=Color(0xFF794D27)
private val FovynColors=lightColorScheme(primary=Green,onPrimary=Color.White,background=Stone,onBackground=Green,surface=Color.White,onSurface=Green,outline=Line,error=Warning,onError=Color.White)

@Composable internal fun UnifiedHealthScreen(close:()->Unit,checkOnOpen:Boolean=false){
    val context=androidx.compose.ui.platform.LocalContext.current
    val store=remember{TokenStore(context)}
    val lifecycleOwner=LocalLifecycleOwner.current
    val scope=rememberCoroutineScope()
    var sdk by remember{mutableStateOf<Int?>(null)}
    var reader by remember{mutableStateOf<HealthReader?>(null)}
    var granted by remember{mutableStateOf<Set<String>>(emptySet())}
    var permissionKnown by remember{mutableStateOf(false)}
    var refresh by remember{mutableStateOf(0)}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf<String?>(null)}
    var result by remember{mutableStateOf<HealthCheckResult?>(null)}
    var results by remember{mutableStateOf<Map<HealthCategory,HealthCategoryResult>>(emptyMap())}
    var lastSync by remember{mutableStateOf(store.lastSync())}
    var resumed by remember{mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))}
    var initialCheckConsumed by remember{mutableStateOf(false)}

    val permissionLauncher=rememberLauncherForActivityResult(PermissionController.createRequestPermissionResultContract()){
        // The contract can return only permissions involved in that screen,
        // so re-query the actual granted set rather than treating it as truth.
        refresh++
        Log.i("FovynHealthCheck","Permission screen closed; refreshing grants")
    }
    DisposableEffect(lifecycleOwner){
        val observer=LifecycleEventObserver{_,event->when(event){
            Lifecycle.Event.ON_RESUME->{resumed=true;refresh++;lastSync=store.lastSync()}
            Lifecycle.Event.ON_PAUSE->resumed=false
            else->Unit
        }}
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose{lifecycleOwner.lifecycle.removeObserver(observer)}
    }
    LaunchedEffect(refresh){
        permissionKnown=false
        try{
            val status=withContext(Dispatchers.IO){HealthConnectClient.getSdkStatus(context)}
            sdk=status
            if(status!=HealthConnectClient.SDK_AVAILABLE){reader=null;granted=emptySet();Log.i("FovynHealthCheck","Health Connect unavailable: status=$status");return@LaunchedEffect}
            val current=withContext(Dispatchers.IO){HealthReader(context)}
            reader=current
            val actual=withTimeoutOrNull(7_000){current.granted()}?:throw IllegalStateException("Permission query timed out")
            if(actual!=granted&&!busy){results=emptyMap();result=null}
            granted=actual;permissionKnown=true;error=null
            Log.i("FovynHealthCheck","Health Connect ready; category permissions=${actual.intersect(HealthReader.requiredPermissions).size}/${HealthReader.requiredPermissions.size}")
        }catch(e:CancellationException){throw e}
        catch(e:Exception){
            Log.w("FovynHealthCheck","Permission refresh failed: ${e.javaClass.simpleName}")
            error="Could not confirm Health Connect permissions. Retry or open Health Connect settings."
        }
    }
    fun requestPermissions(){
        val current=reader
        if(current==null){error="Health Connect is not ready. Open its settings or retry.";return}
        error=null
        try{permissionLauncher.launch(HealthReader.requiredPermissions)}
        catch(e:Exception){Log.w("FovynHealthCheck","Permission launch failed: ${e.javaClass.simpleName}");error="Could not open the permission screen. Open Health Connect settings and review Fovyn's access."}
    }
    fun openSettings(){
        try{context.startActivity(HealthConnectClient.getHealthConnectManageDataIntent(context))}
        catch(e:Exception){Log.w("FovynHealthCheck","Settings launch failed: ${e.javaClass.simpleName}");error="Open Health Connect from Android settings to review your data and permissions."}
    }
    fun checkData(){
        if(busy)return
        val current=reader
        if(current==null){error="Health Connect is not ready. Open its settings or retry.";return}
        // State changes before launching the asynchronous read so the button
        // always provides visible feedback, even if the first IPC is slow.
        busy=true;error=null;result=null;results=emptyMap()
        scope.launch{
            try{
                val actual=withTimeoutOrNull(7_000){current.granted()}?:throw IllegalStateException("Permission query timed out")
                granted=actual;permissionKnown=true
                Log.i("FovynHealthCheck","Read-only check started")
                result=current.checkData(actual){row->
                    results=results+(row.category to row)
                    if(row.state!=HealthCheckState.CHECKING)Log.i("FovynHealthCheck","${row.category.name}: ${row.state.name}${row.diagnostic?.let{" ($it)"}?:""}")
                }
            }catch(e:CancellationException){throw e}
            catch(e:Exception){
                Log.w("FovynHealthCheck","Read-only check failed: ${e.javaClass.simpleName}")
                error="Could not complete the Health Connect check. Retry after opening Samsung Health. No data was uploaded."
            }finally{busy=false}
        }
    }
    LaunchedEffect(checkOnOpen,resumed,permissionKnown,reader){
        if(checkOnOpen&&resumed&&permissionKnown&&reader!=null&&!initialCheckConsumed){
            initialCheckConsumed=true
            checkData()
        }
    }

    val count=granted.intersect(HealthReader.requiredPermissions).size
    val requiredCount=HealthReader.requiredPermissions.size
    val available=sdk==HealthConnectClient.SDK_AVAILABLE
    val accessHeadline=when{
        sdk!=null&&!available->"Health Connect unavailable"
        error!=null->"Health Connect error"
        busy->"Checking data"
        result!=null->result!!.state.title
        !permissionKnown->"Checking permissions"
        count==0->"Permissions required"
        count<requiredCount->"Some permissions granted"
        else->"Permissions granted"
    }

    MaterialTheme(colorScheme=FovynColors){
        Surface(modifier=Modifier.fillMaxSize(),color=Stone){
            Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(16.dp)){
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.SpaceBetween){
                    TextButton(close){Text("‹  Fovyn",fontWeight=FontWeight.SemiBold)}
                    Text("HEALTH",style=MaterialTheme.typography.labelSmall,letterSpacing=1.8.sp,color=Muted)
                }
                Column(verticalArrangement=Arrangement.spacedBy(5.dp)){
                    Text("Health Connect",fontSize=30.sp,fontWeight=FontWeight.Bold,color=Green)
                    Text("Your health data, in your control.",style=MaterialTheme.typography.bodyMedium,color=Muted)
                }
                Column(Modifier.fillMaxWidth().background(Deep,RoundedCornerShape(24.dp)).padding(20.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                    Text("PRIVATE CONNECTION",fontSize=10.sp,letterSpacing=1.5.sp,color=Lime,fontWeight=FontWeight.Bold)
                    Text(accessHeadline,fontSize=23.sp,color=Color.White,fontWeight=FontWeight.SemiBold)
                    val availableCount=result?.categories?.count{it.state==HealthCheckState.AVAILABLE}?:0
                    val completedCount=results.values.count{it.state!=HealthCheckState.CHECKING}
                    Text(when{
                        sdk!=null&&!available->if(sdk==HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)"Install or update Health Connect, then return." else "Health Connect is not supported or available on this phone."
                        error!=null->error!!
                        busy->"Checking category ${minOf(completedCount+1,HealthCategory.entries.size)} of ${HealthCategory.entries.size} · last 14 days."
                        result!=null&&result!!.state==HealthCheckState.AVAILABLE->"$availableCount of ${HealthCategory.entries.size} categories contain records."+(if(result!!.incomplete)" Some categories need attention below." else "")
                        result!=null&&result!!.state==HealthCheckState.EMPTY->"No records shared in the last 14 days. Open Samsung Health and check its Health Connect sharing settings."
                        result!=null&&result!!.state==HealthCheckState.PERMISSIONS_REQUIRED->"Grant remaining category permissions, then check again."
                        result!=null&&result!!.state==HealthCheckState.ERROR->"One or more granted categories could not be read. See details below and retry."
                        permissionKnown->"$count of $requiredCount data categories granted. Check what Samsung Health has shared recently."
                        else->"Confirming access with Android Health Connect."
                    },color=Color(0xFFDCE7DF),style=MaterialTheme.typography.bodyMedium)
                    if(busy)LinearProgressIndicator(progress={completedCount.toFloat()/HealthCategory.entries.size},modifier=Modifier.fillMaxWidth(),color=Lime,trackColor=Green)
                    Button(onClick={checkData()},enabled=!busy&&available&&reader!=null,modifier=Modifier.fillMaxWidth().height(50.dp),shape=RoundedCornerShape(14.dp),colors=androidx.compose.material3.ButtonDefaults.buttonColors(containerColor=Lime,contentColor=Deep)){Text(if(busy)"Checking data…" else "Check data",fontWeight=FontWeight.SemiBold)}
                    Text("Read-only · no health data uploaded",color=Color(0xFFDCE7DF),style=MaterialTheme.typography.labelMedium)
                }
                HealthCard{
                    Text("Data categories",fontWeight=FontWeight.Bold,fontSize=17.sp)
                    Text("Records shared within the last 14 days. An unavailable category is not treated as zero activity.",color=Muted,style=MaterialTheme.typography.bodySmall)
                    HealthCategory.entries.forEach{category->
                        val row=results[category]
                        val state=row?.state?:when{
                            !permissionKnown->null
                            HealthReader.permission(category) in granted->HealthCheckState.PERMISSIONS_GRANTED
                            else->HealthCheckState.PERMISSIONS_REQUIRED
                        }
                        Column(Modifier.fillMaxWidth().border(1.dp,Line,RoundedCornerShape(12.dp)).padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically){
                                Text(category.title,fontWeight=FontWeight.Medium,modifier=Modifier.weight(1f))
                                Text(state?.title?:"Not checked",style=MaterialTheme.typography.labelMedium,color=when(state){HealthCheckState.ERROR,HealthCheckState.PERMISSIONS_REQUIRED->Warning;else->Muted})
                            }
                            if(row?.detail!=null)Text(row.detail,color=Warning,style=MaterialTheme.typography.bodySmall)
                            else if(row?.state==HealthCheckState.AVAILABLE)Text("Records found in the last 14 days",color=Muted,style=MaterialTheme.typography.bodySmall)
                        }
                    }
                    OutlinedButton(onClick={requestPermissions()},enabled=!busy&&available&&reader!=null,modifier=Modifier.fillMaxWidth().height(48.dp),shape=RoundedCornerShape(14.dp)){Text("Review permissions")}
                    TextButton(onClick={openSettings()},modifier=Modifier.fillMaxWidth()){Text("Open Health Connect settings")}
                    if(error!=null||!permissionKnown)TextButton(onClick={error=null;refresh++},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Retry connection")}
                }
                HealthCard{
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Box(Modifier.background(SoftGreen,RoundedCornerShape(40.dp)).padding(horizontal=12.dp,vertical=6.dp)){Text("UPLOADS OFF",fontWeight=FontWeight.Bold,style=MaterialTheme.typography.labelSmall)}
                        Text("Read-only test",fontWeight=FontWeight.SemiBold,color=Muted)
                    }
                    Text("Manual sync",fontSize=17.sp,fontWeight=FontWeight.Bold)
                    Text("Waiting for approval. Keep your existing Fovyn Health companion installed and running. This installation will not upload or run background sync.",style=MaterialTheme.typography.bodyMedium,color=Muted)
                    Text(lastSync?.let{"Last successful sync from this installation: $it"}?:"No successful sync from this installation yet.",style=MaterialTheme.typography.bodySmall,color=Muted)
                }
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}

@Composable private fun HealthCard(content:@Composable ()->Unit){
    Column(Modifier.fillMaxWidth().background(Color.White,RoundedCornerShape(20.dp)).border(1.dp,Line,RoundedCornerShape(20.dp)).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){content()}
}
