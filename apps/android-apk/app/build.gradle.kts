plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.sigre.quessua"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sigre.quessua"
        minSdk = 26
        targetSdk = 35
        versionCode = 243
        versionName = "2.4.0"

        buildConfigField(
            "String",
            "SIGRE_LOCAL_ENTRY_URL",
            "\"https://appassets.androidplatform.net/index.html\""
        )
        buildConfigField("String", "SIGRE_PUBLISHER", "\"Sigre Tech\"")
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        create("release") {
            val keystorePath = System.getenv("SIGRE_KEYSTORE_PATH")
            if (!keystorePath.isNullOrBlank()) {
                storeFile = file(keystorePath)
                storePassword = System.getenv("SIGRE_KEYSTORE_PASSWORD") ?: ""
                keyAlias = System.getenv("SIGRE_KEY_ALIAS") ?: ""
                keyPassword = System.getenv("SIGRE_KEY_PASSWORD") ?: ""
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            // Mantém o bytecode limpo e auditável (sem ofuscação agressiva que gere falsos positivos)
            isMinifyEnabled = false
            isShrinkResources = false
            isDebuggable = false
            val hasCustomKeystore = !System.getenv("SIGRE_KEYSTORE_PATH").isNullOrBlank()
            signingConfig = if (hasCustomKeystore) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            isDebuggable = true
        }
    }

    androidResources {
        noCompress += listOf("woff2", "webp", "png", "ico", "svg", "json")
    }

    packaging {
        resources {
            excludes += listOf("/META-INF/{AL2.0,LGPL2.1}")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("com.google.android.material:material:1.12.0")
}
